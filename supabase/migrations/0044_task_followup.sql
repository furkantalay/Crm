-- Admin'in verdiği görevler: yalnız veren + alan görür, alan kişi 30 dk'da bir takip edilir,
-- durum bildirimi verebilir, kapatırken açıklama yazmak zorundadır.

alter table tasks add column if not exists nag_minutes int;
alter table tasks add column if not exists updates jsonb not null default '[]'::jsonb;
alter table tasks add column if not exists last_update_at timestamptz;

-- Görünürlük: admin'in verdiği görevi başka admin/yönetici göremez.
drop policy if exists tasks_read on tasks;
create policy tasks_read on tasks for select to authenticated using (
  company_id = (select current_company_id())
  and (created_by = (select auth.uid()) or assignee = (select auth.uid())
       or ((select current_user_role()) in ('admin', 'yonetici')
           and not exists (select 1 from profiles p where p.id = tasks.created_by and p.role = 'admin'))));

-- Admin başkasına görev verince otomatik 30 dk takip.
create or replace function tasks_set_nag() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.nag_minutes is null and new.assignee is not null and new.assignee <> new.created_by
     and exists (select 1 from profiles where id = new.created_by and role = 'admin') then
    new.nag_minutes := 30;
  end if;
  return new;
end $$;
drop trigger if exists tasks_set_nag on tasks;
create trigger tasks_set_nag before insert on tasks for each row execute function tasks_set_nag();

-- Alan kişi durum bildirir: veren kişiye gider, takip sayacı sıfırlanır.
create or replace function task_report(p_id bigint, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare t tasks%rowtype; me uuid := auth.uid(); v_name text; v_note text := nullif(trim(p_note), '');
begin
  select * into t from tasks where id = p_id and company_id = current_company_id();
  if not found then raise exception 'Görev bulunamadı'; end if;
  if t.assignee is distinct from me then raise exception 'Yalnız görevi alan kişi durum bildirebilir'; end if;
  if t.status <> 'acik' then raise exception 'Görev açık değil'; end if;
  if v_note is null or length(v_note) < 5 then raise exception 'Ne aşamada olduğunu yaz.'; end if;
  update tasks set updates = updates || jsonb_build_array(jsonb_build_object('at', now(), 'note', v_note)),
         last_update_at = now() where id = p_id;
  if t.created_by <> me then
    select full_name into v_name from profiles where id = me;
    insert into notifications (company_id, user_id, customer_id, title, body, link, kind)
    values (t.company_id, t.created_by, t.customer_id, '💬 ' || v_name || ' durum bildirdi: ' || t.title, v_note, '/asistan', 'gorev');
  end if;
end $$;
grant execute on function task_report(bigint, text) to authenticated;

-- Durum değiştirme: başkasının verdiği işi kapatırken açıklama zorunlu; iptal/geri açma yalnız verende.
create or replace function task_set_status(p_id bigint, p_status text, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare t tasks%rowtype; me uuid := auth.uid(); v_name text; v_note text := nullif(trim(p_note), '');
  v_creator_admin boolean; v_is_creator boolean; v_is_assignee boolean;
begin
  select * into t from tasks where id = p_id and company_id = current_company_id();
  if not found then raise exception 'Görev bulunamadı'; end if;
  if p_status not in ('acik', 'yapildi', 'iptal') then raise exception 'Geçersiz durum'; end if;
  v_creator_admin := exists (select 1 from profiles where id = t.created_by and role = 'admin');
  v_is_creator := t.created_by = me;
  v_is_assignee := t.assignee = me;
  if not (v_is_creator or v_is_assignee or (current_user_role() = 'admin' and not v_creator_admin)) then
    raise exception 'Yetkisiz';
  end if;
  if p_status in ('iptal', 'acik') and not v_is_creator and not (current_user_role() = 'admin' and not v_creator_admin) then
    raise exception 'Bu görevi yalnız veren kişi iptal edebilir veya geri açabilir';
  end if;
  if p_status = 'yapildi' and not v_is_creator and (v_note is null or length(v_note) < 10) then
    raise exception 'Görevi kapatmak için ne yaptığını açıkla (en az 10 karakter).';
  end if;
  update tasks set status = p_status,
         done_at = case when p_status = 'yapildi' then now() end,
         done_note = case when p_status = 'yapildi' then v_note else done_note end,
         last_reminded_at = case when p_status = 'acik' then null else last_reminded_at end,
         remind_count = case when p_status = 'acik' then 0 else remind_count end
   where id = p_id;
  if p_status = 'yapildi' and not v_is_creator then
    select full_name into v_name from profiles where id = me;
    insert into notifications (company_id, user_id, customer_id, title, body, link, kind)
    values (t.company_id, t.created_by, t.customer_id, '✅ ' || v_name || ' tamamladı: ' || t.title,
            'Açıklama: ' || v_note, '/asistan', 'gorev');
  end if;
end $$;

-- Hatırlatıcı: takipli görevlerde mesai içinde her nag_minutes dakikada bir hesap sorar.
create or replace function task_reminders() returns integer
language plpgsql security definer set search_path = public as $$
declare t record; n int := 0; v_now timestamp := now() at time zone 'Europe/Istanbul';
  v_today_start timestamptz; s jsonb; v_last timestamptz; v_quiet interval; v_boss text; v_title text; v_body text;
begin
  for t in
    select k.*, c.settings, coalesce(k.assignee, k.created_by) as who, pa.full_name as who_name
      from tasks k join companies c on c.id = k.company_id
      join profiles pa on pa.id = coalesce(k.assignee, k.created_by)
     where k.status = 'acik' and pa.is_active
  loop
    s := coalesce(t.settings->'speed', '{}'::jsonb);
    continue when not (extract(isodow from v_now)::int = any(coalesce(
                         (select array_agg(x::int) from jsonb_array_elements_text(s->'days') x), array[1,2,3,4,5,6])))
              or v_now::time < coalesce(s->>'start', '09:00')::time
              or v_now::time > coalesce(s->>'end', '19:00')::time;
    v_today_start := (v_now::date + coalesce(s->>'start', '09:00')::time) at time zone 'Europe/Istanbul';

    -- Takipli görev (admin verdi): her 30 dk hesap sor.
    if t.nag_minutes is not null and t.assignee is not null and t.assignee <> t.created_by then
      v_last := greatest(coalesce(t.last_reminded_at, t.created_at), coalesce(t.last_update_at, t.created_at));
      if v_last <= now() - make_interval(mins => t.nag_minutes - 2) then
        select split_part(full_name, ' ', 1) into v_boss from profiles where id = t.created_by;
        v_quiet := now() - greatest(t.created_at, coalesce(t.last_update_at, t.created_at));
        if t.remind_count >= 5 then
          v_title := '🚨 ' || (t.remind_count + 1) || '. uyarı: ' || t.title;
          v_body := 'Bu iş hâlâ açık. ' || v_boss || ' Bey açıklama bekliyor. Hemen bitir ya da "Durum bildir" ile ne aşamada olduğunu yaz.';
        elsif t.remind_count >= 2 then
          v_title := '⚠️ Hâlâ bekliyor: ' || t.title;
          v_body := v_boss || ' Bey soruyor: neden bitmedi? Bitirdiysen "Yapıldı" de ve ne yaptığını yaz, bitmediyse durum bildir.';
        else
          v_title := '⏳ Görev ne durumda: ' || t.title;
          v_body := v_boss || ' Bey bu işin hızlı bitmesini bekliyor. Bitirince "Yapıldı" de, değilse durum bildir.';
        end if;
        insert into notifications (company_id, user_id, customer_id, title, body, link, kind)
        values (t.company_id, t.assignee, t.customer_id, v_title, v_body, '/gorevler', 'gorev');
        update tasks set last_reminded_at = now(), remind_count = remind_count + 1 where id = t.id;
        n := n + 1;
        -- 3 saattir ses yoksa verene haber ver (3 saatte bir).
        if v_quiet > interval '3 hours' and (t.boss_warned_at is null or t.boss_warned_at < now() - interval '3 hours') then
          insert into notifications (company_id, user_id, customer_id, title, body, link, kind)
          values (t.company_id, t.created_by, t.customer_id, '⚠️ ' || t.who_name || ' yanıt vermiyor: ' || t.title,
                  (t.remind_count + 1) || ' kez soruldu, ' || floor(extract(epoch from v_quiet) / 3600) || ' saattir durum bildirmedi.', '/asistan', 'gorev');
          update tasks set boss_warned_at = now() where id = t.id;
        end if;
      end if;
      continue;
    end if;

    if t.due_at is not null and t.due_at <= now() then
      if t.last_reminded_at is null or t.last_reminded_at < now() - interval '3 hours' then
        insert into notifications (company_id, user_id, customer_id, title, body, link)
        values (t.company_id, t.who, t.customer_id,
                case when t.due_at < now() - interval '1 hour' then '⏰ Gecikti: ' else '⏰ Zamanı geldi: ' end || t.title,
                'Son tarih: ' || to_char(t.due_at at time zone 'Europe/Istanbul', 'DD.MM HH24:MI'),
                case when t.assignee is null or t.assignee = t.created_by then '/asistan' else '/gorevler' end);
        update tasks set last_reminded_at = now(), remind_count = remind_count + 1 where id = t.id;
        n := n + 1;
      end if;
      if t.assignee is not null and t.assignee <> t.created_by and t.due_at < now() - interval '1 day'
         and (t.boss_warned_at is null or t.boss_warned_at < now() - interval '1 day') then
        insert into notifications (company_id, user_id, customer_id, title, body, link)
        values (t.company_id, t.created_by, t.customer_id, '⚠️ ' || t.who_name || ' geciktirdi: ' || t.title,
                (now()::date - t.due_at::date) || ' gündür bekliyor, ' || t.remind_count || ' kez hatırlatıldı', '/asistan');
        update tasks set boss_warned_at = now() where id = t.id;
      end if;
    elsif t.due_at is null and (t.last_reminded_at is null or t.last_reminded_at < v_today_start)
          and t.created_at < v_today_start then
      insert into notifications (company_id, user_id, customer_id, title, body, link)
      values (t.company_id, t.who, t.customer_id, '📌 Açık işin var: ' || t.title, t.details,
              case when t.assignee is null or t.assignee = t.created_by then '/asistan' else '/gorevler' end);
      update tasks set last_reminded_at = now(), remind_count = remind_count + 1 where id = t.id;
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

-- Mevcut açık admin görevlerini de takibe al.
update tasks k set nag_minutes = 30
 where k.status = 'acik' and k.nag_minutes is null and k.assignee is not null and k.assignee <> k.created_by
   and exists (select 1 from profiles p where p.id = k.created_by and p.role = 'admin');
