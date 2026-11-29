-- Memnuniyet aramaları: vade, satışçı hatırlatmaları, ek satış (diğer eğitimler / reklam yönetimi) ve Google yorumu takibi,
-- şikâyette patrona anında bildirim, akşam patrona satışçı bazında özet.

alter table satisfaction_calls
  add column if not exists due_on date,
  add column if not exists pitched_trainings boolean,
  add column if not exists pitched_ads boolean,
  add column if not exists review_asked boolean,
  add column if not exists review_link_sent boolean,
  add column if not exists review_done boolean,
  add column if not exists review_followup_on date,
  add column if not exists updated_by uuid references profiles(id),
  add column if not exists updated_at timestamptz;
create index if not exists satisfaction_due on satisfaction_calls (company_id, responsible_id, status, due_on);

update companies set settings = settings || jsonb_build_object('satisfaction', coalesce(settings->'satisfaction', '{}'::jsonb) || jsonb_build_object(
  'review_url', 'https://maps.app.goo.gl/d3QWQMQNvbx2LAKk8', 'due_days', 7, 'review_followup_days', 3))
where id = '7d11b3ec-2a90-4714-beb6-d3fc88a7668b';

update satisfaction_calls s set due_on = coalesce(sa.order_date, s.created_at::date) + 7
from sales sa where sa.id = s.sale_id and s.due_on is null;
update satisfaction_calls set due_on = created_at::date + 7 where due_on is null;

create or replace function satisfaction_before() returns trigger
language plpgsql security definer set search_path = public as $$
declare cfg jsonb; v_today date := (now() at time zone 'Europe/Istanbul')::date;
begin
  select coalesce(settings->'satisfaction', '{}'::jsonb) into cfg from companies where id = new.company_id;
  if tg_op = 'INSERT' then
    if new.due_on is null then
      new.due_on := coalesce((select order_date from sales where id = new.sale_id), v_today) + coalesce((cfg->>'due_days')::int, 7);
    end if;
    return new;
  end if;
  -- güncelleme
  if new.status is distinct from old.status or new.note is distinct from old.note
     or new.pitched_trainings is distinct from old.pitched_trainings or new.pitched_ads is distinct from old.pitched_ads
     or new.review_asked is distinct from old.review_asked or new.review_link_sent is distinct from old.review_link_sent
     or new.review_done is distinct from old.review_done then
    new.updated_at := now();
    new.updated_by := coalesce(auth.uid(), new.updated_by);
  end if;
  if auth.uid() is not null and new.status = 'memnun' and old.status is distinct from 'memnun' and not coalesce(new.review_asked, false) then
    raise exception 'Memnun müşteriden Google yorumu isteyin ve "Google yorumu istedim" kutusunu işaretleyin.';
  end if;
  if new.status = 'ulasilamadi' and old.status is distinct from 'ulasilamadi' then
    new.due_on := v_today + 1;   -- yarın tekrar listede
  end if;
  if new.status = 'memnun' and not coalesce(new.review_done, false) and new.review_followup_on is null then
    new.review_followup_on := v_today + coalesce((cfg->>'review_followup_days')::int, 3);
  end if;
  if coalesce(new.review_done, false) then new.review_followup_on := null; end if;
  return new;
end $$;
drop trigger if exists satisfaction_before on satisfaction_calls;
create trigger satisfaction_before before insert or update on satisfaction_calls for each row execute function satisfaction_before();

create or replace function satisfaction_after() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_cust text; v_by text; p record;
begin
  if new.status = 'sikayet_var' and old.status is distinct from 'sikayet_var' then
    select full_name into v_cust from customers where id = new.customer_id;
    select full_name into v_by from profiles where id = coalesce(new.updated_by, new.responsible_id);
    for p in select id from profiles where company_id = new.company_id and is_active and owner_alerts loop
      insert into notifications (company_id, user_id, customer_id, title, body, link, kind)
      values (new.company_id, p.id, new.customer_id, '⚠️ Memnuniyet aramasında şikâyet',
              concat_ws(' · ', v_cust, v_by, left(new.note, 200)), '/datalar/' || new.customer_id, 'gorev');
    end loop;
  end if;
  return new;
end $$;
drop trigger if exists satisfaction_after on satisfaction_calls;
create trigger satisfaction_after after update on satisfaction_calls for each row execute function satisfaction_after();

-- Aktif satışçılar (WEB ve emanet hesapları hariç)
create or replace function active_sellers(p_company uuid) returns setof uuid
language sql stable security definer set search_path = public as $$
  select id from profiles where company_id = p_company and is_active and role = 'satisci'
    and upper(full_name) <> 'WEB' and full_name !~* 'emanet';
$$;
revoke execute on function active_sellers(uuid) from public, anon, authenticated;

-- Her iş günü 10:05: sahipsiz/ayrılanların bekleyen aramalarını dağıt, satışçılara günün listesini bildir
create or replace function satisfaction_morning() returns void
language plpgsql security definer set search_path = public as $$
declare co record; r record; v_to uuid; v_today date := (now() at time zone 'Europe/Istanbul')::date; v_due int; v_rev int;
begin
  if extract(isodow from v_today) = 7 then return; end if;
  for co in select id from companies where settings ? 'satisfaction' loop
    for r in
      select s.id, s.sold_by from satisfaction_calls s left join profiles p on p.id = s.responsible_id
      where s.company_id = co.id and s.status in ('bekliyor','ulasilamadi')
        and (s.responsible_id is null or not coalesce(p.is_active, false) or upper(p.full_name) = 'WEB')
      order by s.due_on
    loop
      v_to := null;
      if r.sold_by in (select active_sellers(co.id)) then v_to := r.sold_by; end if;
      if v_to is null then
        select a.id into v_to from active_sellers(co.id) a(id)
        order by (select count(*) from satisfaction_calls x where x.responsible_id = a.id and x.status in ('bekliyor','ulasilamadi')), random() limit 1;
      end if;
      update satisfaction_calls set responsible_id = v_to where id = r.id;
    end loop;

    for r in select a.id from active_sellers(co.id) a(id) loop
      select count(*) into v_due from satisfaction_calls
      where responsible_id = r.id and status in ('bekliyor','ulasilamadi') and due_on <= v_today;
      select count(*) into v_rev from satisfaction_calls
      where responsible_id = r.id and status = 'memnun' and not coalesce(review_done, false) and review_followup_on <= v_today;
      if v_due + v_rev > 0 then
        insert into notifications (company_id, user_id, title, body, link, kind)
        values (co.id, r.id, '📞 Bugün ' || v_due || ' memnuniyet araması' || case when v_rev > 0 then ' + ' || v_rev || ' yorum hatırlatması' else '' end,
                'Memnuniyet araması zorunlu. Diğer eğitimleri ve reklam yönetimini anlatın, memnun olandan Google yorumu isteyin.',
                '/memnuniyet?gorunum=bugun', 'gorev');
      end if;
    end loop;
  end loop;
end $$;
revoke execute on function satisfaction_morning() from public, anon, authenticated;

-- 15:00: bekleyeni olup bugün hiç arama yapmayanı uyar
create or replace function satisfaction_nudge() returns void
language plpgsql security definer set search_path = public as $$
declare co record; r record; v_today date := (now() at time zone 'Europe/Istanbul')::date; v_due int; v_done int;
begin
  if extract(isodow from v_today) = 7 then return; end if;
  for co in select id from companies where settings ? 'satisfaction' loop
    for r in select a.id from active_sellers(co.id) a(id) loop
      select count(*) into v_due from satisfaction_calls where responsible_id = r.id and status in ('bekliyor','ulasilamadi') and due_on <= v_today;
      select count(*) into v_done from satisfaction_calls where updated_by = r.id and (updated_at at time zone 'Europe/Istanbul')::date = v_today;
      if v_due > 0 and v_done = 0 then
        insert into notifications (company_id, user_id, title, body, link, kind)
        values (co.id, r.id, '⏰ Bugün henüz memnuniyet araması yapmadın', v_due || ' kişi seni bekliyor. Gün sonunda Furkan Bey''e sayılar raporlanıyor.',
                '/memnuniyet?gorunum=bugun', 'gorev');
      end if;
    end loop;
  end loop;
end $$;
revoke execute on function satisfaction_nudge() from public, anon, authenticated;

-- Satışçı bazında günün memnuniyet özeti
create or replace function satisfaction_report(p_company uuid, p_day date) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x order by x->>'ad'), '[]'::jsonb) from (
    select jsonb_build_object(
      'ad', p.full_name,
      'aranan', count(s.id) filter (where s.status <> 'bekliyor'),
      'memnun', count(s.id) filter (where s.status = 'memnun'),
      'sikayet', count(s.id) filter (where s.status = 'sikayet_var'),
      'ulasilamadi', count(s.id) filter (where s.status = 'ulasilamadi'),
      'diger_egitim', count(s.id) filter (where s.pitched_trainings),
      'reklam_yonetimi', count(s.id) filter (where s.pitched_ads),
      'yorum_istendi', count(s.id) filter (where s.review_asked),
      'link_gonderildi', count(s.id) filter (where s.review_link_sent),
      'yorum_yapti', count(s.id) filter (where s.review_done),
      'bekleyen', (select count(*) from satisfaction_calls b where b.responsible_id = p.id and b.status in ('bekliyor','ulasilamadi') and b.due_on <= p_day)) x
    from profiles p
    left join satisfaction_calls s on s.updated_by = p.id and (s.updated_at at time zone 'Europe/Istanbul')::date = p_day
    where p.company_id = p_company and p.id in (select active_sellers(p_company))
    group by p.id, p.full_name) t;
$$;
revoke execute on function satisfaction_report(uuid, date) from public, anon, authenticated;

create or replace function satisfaction_report_me(p_day date default null) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when current_user_role() in ('admin','yonetici') then
    satisfaction_report(current_company_id(), coalesce(p_day, (now() at time zone 'Europe/Istanbul')::date)) end;
$$;
revoke execute on function satisfaction_report_me(date) from public, anon;
grant execute on function satisfaction_report_me(date) to authenticated;

-- 17:35: patrona özet bildirimi
create or replace function satisfaction_eod() returns void
language plpgsql security definer set search_path = public as $$
declare co record; v_today date := (now() at time zone 'Europe/Istanbul')::date; rep jsonb; v_body text; p record; v_tot int;
begin
  if extract(isodow from v_today) = 7 then return; end if;
  for co in select id from companies where settings ? 'satisfaction' loop
    rep := satisfaction_report(co.id, v_today);
    select coalesce(sum((x->>'aranan')::int), 0) into v_tot from jsonb_array_elements(rep) x;
    select string_agg(format('%s: %s arama (%s memnun, %s şikâyet), %s diğer eğitim, %s reklam yönetimi, %s yorum istendi, %s bekleyen',
             x->>'ad', x->>'aranan', x->>'memnun', x->>'sikayet', x->>'diger_egitim', x->>'reklam_yonetimi', x->>'yorum_istendi', x->>'bekleyen'), E'\n')
      into v_body from jsonb_array_elements(rep) x;
    for p in select id from profiles where company_id = co.id and is_active and role = 'admin' and owner_alerts loop
      insert into notifications (company_id, user_id, title, body, link, kind)
      values (co.id, p.id, '📞 Memnuniyet bugün: ' || v_tot || ' arama', v_body, '/memnuniyet?gorunum=rapor', 'gorev');
    end loop;
  end loop;
end $$;
revoke execute on function satisfaction_eod() from public, anon, authenticated;

select cron.unschedule(j) from unnest(array['satisfaction-morning','satisfaction-nudge','satisfaction-eod']) j
where exists (select 1 from cron.job where jobname = j);
select cron.schedule('satisfaction-morning', '5 7 * * 1-6', 'select public.satisfaction_morning()');
select cron.schedule('satisfaction-nudge', '0 12 * * 1-6', 'select public.satisfaction_nudge()');
select cron.schedule('satisfaction-eod', '35 14 * * 1-6', 'select public.satisfaction_eod()');

-- Başlangıç: hatırlatma ve raporlar settings.satisfaction.start_date'ten (2026-12-01) itibaren çalışır
-- (canlıda üç fonksiyona "v_today < start_date ise çık" satırı eklendi).
update companies set settings = jsonb_set(settings, '{satisfaction,start_date}', '"2026-12-01"') where id = '7d11b3ec-2a90-4714-beb6-d3fc88a7668b';
