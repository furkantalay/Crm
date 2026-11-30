-- 30 Kasım (2):
--  1) Görev doğrulama: alan kişi "yaptım" (tik) deyince sistem kayıtlara bakar.
--     Müşteri + kanıt bulunursa görev sistemce teyit edilir, verene "✅ Sistem doğruladı" gider;
--     beklenen kayıt yoksa "⚠️ Sistemde kayıt yok" gider ve görev veren kişinin teyidini bekler.
--  2) Satış kutlaması: satışçıya kendi satışında "kutlama" bildirimi (ekranda konfeti + fanfar).
--  3) Bildirimler anlık: notifications Realtime yayınına eklendi.
--  4) my_prim_next(): satışçıya yalnız bir sonraki aylık/günlük kademe ve o kademedeki prim.

alter table tasks add column if not exists verify jsonb;
alter table tasks add column if not exists verify_status text;

create or replace function public.task_verify(p_task bigint) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare t tasks%rowtype; v_text text; v_cust bigint; v_cname text; v_items jsonb := '[]'::jsonb; v_expect text[] := '{}';
        v_n int; v_last timestamptz; v_dur int; k text; v_status text; v_any int;
begin
  select * into t from tasks where id = p_task;
  if not found or t.assignee is null then return null; end if;
  v_text := lower(coalesce(t.title, '') || ' ' || coalesce(t.details, ''));
  v_cust := t.customer_id;
  if v_cust is null then
    select c.id into v_cust from customers c
     where c.company_id = t.company_id and c.is_active and c.assigned_to = t.assignee and name_overlap(c.full_name, v_text) >= 2
     order by name_overlap(c.full_name, v_text) desc, c.last_action_at desc nulls last limit 1;
  end if;
  if v_cust is null then
    select c.id into v_cust from customers c
     where c.company_id = t.company_id and c.is_active and name_overlap(c.full_name, v_text) >= 2
     order by name_overlap(c.full_name, v_text) desc, c.last_action_at desc nulls last limit 1;
  end if;
  if v_cust is not null then select full_name into v_cname from customers where id = v_cust; end if;

  if v_text ~* '\m(ara|aras[ıi]n|aray|arama|aranac|aran|telefon|ula[sş])' then v_expect := v_expect || text 'arama'; end if;
  if v_text ~* '\m(sat[ıi][sş]|sat\M|satt|kapat)' then v_expect := v_expect || text 'satis'; end if;
  if v_text ~* '(dekont|[oö]deme)' then v_expect := v_expect || text 'dekont'; end if;
  if v_text ~* 'fatura' then v_expect := v_expect || text 'fatura'; end if;
  if v_text ~* '(memnuniyet|yorum)' then v_expect := v_expect || text 'memnuniyet'; end if;
  if v_text ~* '(toplant|randevu|g[oö]r[uü][sş]me ayarla)' then v_expect := v_expect || text 'toplanti'; end if;
  if v_text ~* '(\mnot\M|not gir|not d[uü][sş]|mesaj|whatsapp|bilgi ver|d[oö]n[uü][sş] yap)' then v_expect := v_expect || text 'not'; end if;
  if v_cust is not null and cardinality(v_expect) = 0 then v_expect := array['herhangi']; end if;

  foreach k in array v_expect loop
    if k in ('arama', 'herhangi') then
      select count(*), max(started_at), max(duration_sec) into v_n, v_last, v_dur from call_logs
       where user_id = t.assignee and started_at >= t.created_at and direction <> 'missed'
         and (v_cust is null or customer_id = v_cust);
      if v_n > 0 then v_items := v_items || jsonb_build_object('tur', 'arama', 'adet', v_n, 'son', v_last,
                        'metin', v_n || ' arama' || case when v_dur > 0 then ' (en uzun ' || ceil(v_dur / 60.0) || ' dk)' else '' end); end if;
    end if;
    if k in ('not', 'arama', 'herhangi') then
      select count(*), max(created_at) into v_n, v_last from interactions
       where user_id = t.assignee and created_at >= t.created_at and coalesce(note, '') <> ''
         and channel not in ('Havuz', 'Excel', 'Satış') and (v_cust is null or customer_id = v_cust);
      if v_n > 0 then v_items := v_items || jsonb_build_object('tur', 'not', 'adet', v_n, 'son', v_last, 'metin', v_n || ' görüşme notu'); end if;
    end if;
    if k in ('satis', 'herhangi') then
      select count(*), max(created_at) into v_n, v_last from sales
       where (seller_id = t.assignee or created_by = t.assignee) and created_at >= t.created_at and is_active
         and (v_cust is null or customer_id = v_cust);
      if v_n > 0 then v_items := v_items || jsonb_build_object('tur', 'satis', 'adet', v_n, 'son', v_last, 'metin', v_n || ' satış kaydı'); end if;
    end if;
    if k in ('dekont', 'herhangi') then
      select count(*), max(created_at) into v_n, v_last from payment_receipts
       where uploaded_by = t.assignee and created_at >= t.created_at and (v_cust is null or customer_id = v_cust);
      if v_n > 0 then v_items := v_items || jsonb_build_object('tur', 'dekont', 'adet', v_n, 'son', v_last, 'metin', v_n || ' dekont yüklendi'); end if;
    end if;
    if k in ('fatura', 'herhangi') then
      select count(*), max(created_at) into v_n, v_last from invoice_requests
       where (created_by = t.assignee or issued_by = t.assignee) and greatest(created_at, coalesce(issued_at, created_at)) >= t.created_at
         and (v_cust is null or customer_id = v_cust);
      if v_n > 0 then v_items := v_items || jsonb_build_object('tur', 'fatura', 'adet', v_n, 'son', v_last, 'metin', v_n || ' fatura kaydı'); end if;
    end if;
    if k in ('memnuniyet', 'herhangi') then
      select count(*), max(updated_at) into v_n, v_last from satisfaction_calls
       where updated_by = t.assignee and updated_at >= t.created_at and status <> 'bekliyor' and (v_cust is null or customer_id = v_cust);
      if v_n > 0 then v_items := v_items || jsonb_build_object('tur', 'memnuniyet', 'adet', v_n, 'son', v_last, 'metin', v_n || ' memnuniyet araması işlendi'); end if;
    end if;
    if k in ('toplanti', 'herhangi') then
      select count(*), max(created_at) into v_n, v_last from meetings
       where (created_by = t.assignee or seller_id = t.assignee) and created_at >= t.created_at and (v_cust is null or customer_id = v_cust);
      if v_n > 0 then v_items := v_items || jsonb_build_object('tur', 'toplanti', 'adet', v_n, 'son', v_last, 'metin', v_n || ' toplantı planlandı'); end if;
    end if;
  end loop;

  -- aynı türü iki kez yazma
  select coalesce(jsonb_agg(x), '[]'::jsonb) into v_items from (select distinct on (x->>'tur') x from jsonb_array_elements(v_items) x) s;
  v_any := jsonb_array_length(v_items);
  v_status := case when cardinality(v_expect) = 0 then 'kontrol_edilemedi'
                   when v_any = 0 then 'bulunamadi'
                   when v_cust is not null then 'dogrulandi'
                   else 'kismen' end;
  return jsonb_build_object('status', v_status, 'musteri_id', v_cust, 'musteri', v_cname, 'beklenen', to_jsonb(v_expect), 'kanit', v_items,
    'ozet', case v_status
      when 'dogrulandi' then coalesce(v_cname || ': ', '') || (select string_agg(x->>'metin', ', ') from jsonb_array_elements(v_items) x)
      when 'kismen' then 'Müşteri belirtilmemiş; genel kayıt: ' || (select string_agg(x->>'metin', ', ') from jsonb_array_elements(v_items) x)
      when 'bulunamadi' then 'Görev verildikten sonra ' || coalesce(v_cname || ' için ', '') || 'sistemde ' ||
                              (select string_agg(case e when 'arama' then 'arama' when 'satis' then 'satış' when 'dekont' then 'dekont'
                                  when 'fatura' then 'fatura' when 'memnuniyet' then 'memnuniyet kaydı' when 'toplanti' then 'toplantı'
                                  when 'not' then 'not' else 'işlem' end, '/') from unnest(v_expect) e) || ' kaydı yok'
      else 'Bu iş CRM dışı; sistemden kontrol edilemedi' end);
end $$;
revoke execute on function public.task_verify(bigint) from public, anon, authenticated;

create or replace function public.task_set_status(p_id bigint, p_status text, p_note text default null)
 returns void language plpgsql security definer set search_path to 'public' as $function$
declare t tasks%rowtype; me uuid := auth.uid(); v_name text; v_note text := nullif(trim(p_note), '');
  v_creator_admin boolean; v_is_creator boolean; v_is_assignee boolean; v_link text; v jsonb; v_st text; v_title text; v_body text;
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
  update tasks set status = p_status,
         done_at = case when p_status = 'yapildi' then now() end,
         done_note = case when p_status = 'yapildi' then v_note else done_note end,
         confirmed_at = case when p_status = 'yapildi' and v_is_creator then now() end,
         confirmed_by = case when p_status = 'yapildi' and v_is_creator then me end,
         verify = case when p_status = 'acik' then null else verify end,
         verify_status = case when p_status = 'acik' then null else verify_status end,
         last_reminded_at = case when p_status = 'acik' then null else last_reminded_at end,
         remind_count = case when p_status = 'acik' then 0 else remind_count end
   where id = p_id;
  if p_status = 'yapildi' and not v_is_creator then
    v := task_verify(p_id);
    v_st := coalesce(v->>'status', 'kontrol_edilemedi');
    update tasks set verify = v, verify_status = v_st,
           confirmed_at = case when v_st = 'dogrulandi' then now() end
     where id = p_id;
    select full_name into v_name from profiles where id = me;
    select case when role in ('admin','yonetici','analist') then '/asistan' else '/gorevler' end into v_link from profiles where id = t.created_by;
    v_title := case v_st
      when 'dogrulandi' then '✅ Sistem doğruladı: ' || v_name || ' — ' || t.title
      when 'bulunamadi' then '⚠️ ' || v_name || ' yaptım dedi, sistemde kayıt yok: ' || t.title
      else '☑️ ' || v_name || ' tikledi: ' || t.title end;
    v_body := concat_ws(' · ', v->>'ozet',
      case when v_st = 'dogrulandi' then 'Görev kapandı.' else 'Yapıldı mı? Teyit edin.' end, 'Not: ' || v_note);
    insert into notifications (company_id, user_id, customer_id, title, body, link, kind)
    values (t.company_id, t.created_by, coalesce(t.customer_id, (v->>'musteri_id')::bigint), v_title, v_body, v_link, 'gorev');
    if v_st = 'dogrulandi' then
      insert into notifications (company_id, user_id, customer_id, title, body, link, kind)
      values (t.company_id, me, t.customer_id, '✔️ Sistem teyit etti: ' || t.title, v->>'ozet', '/gorevler', 'gorev');
    end if;
  end if;
end $function$;

-- ---------------------------------------------------------------- Satış kutlaması
create or replace function public.celebrate_sale() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_role text; v_name text; v_cust text; v_today numeric; v_month numeric; v_next numeric; v_next_val text;
        v_day_next numeric; v_d date := (now() at time zone 'Europe/Istanbul')::date;
begin
  if not new.is_active or new.legacy_id is not null or new.order_date < v_d - 1 then return new; end if;
  select role::text, split_part(full_name, ' ', 1) into v_role, v_name from profiles where id = new.seller_id;
  if v_role is distinct from 'satisci' or upper(v_name) = 'WEB' then return new; end if;
  select full_name into v_cust from customers where id = new.customer_id;
  select coalesce(sum(amount), 0) into v_today from sales where seller_id = new.seller_id and is_active and order_date = v_d;
  select coalesce(sum(amount), 0) into v_month from sales where seller_id = new.seller_id and is_active
     and order_date >= date_trunc('month', v_d)::date;
  select min(min_amount) into v_next from commission_rules where company_id = new.company_id and period = 'monthly' and is_active and min_amount > v_month;
  select min(min_amount) into v_day_next from commission_rules where company_id = new.company_id and period = 'daily' and is_active and min_amount > v_today;
  insert into notifications (company_id, user_id, customer_id, title, body, link, kind, sticky)
  values (new.company_id, new.seller_id, new.customer_id,
          '🎉 TEBRİKLER ' || upper(v_name) || '! ' || to_char(new.amount, 'FM999G999G990') || ' ₺ SATIŞ!',
          concat_ws(' · ', v_cust, 'Bugün ' || to_char(v_today, 'FM999G999G990') || ' ₺', 'Bu ay ' || to_char(v_month, 'FM999G999G990') || ' ₺',
                    case when v_day_next is not null then 'günlük prime ' || to_char(v_day_next - v_today, 'FM999G999G990') || ' ₺ kaldı' end,
                    case when v_next is not null then 'aylık kademeye ' || to_char(v_next - v_month, 'FM999G999G990') || ' ₺ kaldı' end),
          '/', 'kutlama', false);
  return new;
exception when others then return new;
end $$;
drop trigger if exists trg_celebrate_sale on sales;
create trigger trg_celebrate_sale after insert on sales for each row execute function celebrate_sale();

-- ---------------------------------------------------------------- Bildirimler anlık
alter publication supabase_realtime add table public.notifications;

-- ---------------------------------------------------------------- Prim: bir sonraki kademe
create or replace function public.my_prim_next() returns jsonb
language sql stable security definer set search_path = public as $$
  with me as (select id, company_id from profiles where id = auth.uid() and is_active and commission_eligible
              and coalesce((select (settings->>'show_own_commission')::boolean from companies c where c.id = profiles.company_id), false)),
  d as (select (now() at time zone 'Europe/Istanbul')::date as today),
  tot as (select (select coalesce(sum(s.amount), 0) from sales s, me where s.seller_id = me.id and s.is_active
                    and s.order_date >= date_trunc('month', (select today from d))::date) as month_total,
                 (select coalesce(sum(s.amount), 0) from sales s, me where s.seller_id = me.id and s.is_active
                    and s.order_date = (select today from d)) as today_total),
  nm as (select r.min_amount, case when r.kind = 'percent' then round(r.min_amount * r.value / 100) else r.value end as prim, r.kind, r.value
           from commission_rules r, me, tot where r.company_id = me.company_id and r.period = 'monthly' and r.is_active and r.min_amount > tot.month_total
           order by r.min_amount limit 1),
  nd as (select r.min_amount, r.value as prim from commission_rules r, me, tot
           where r.company_id = me.company_id and r.period = 'daily' and r.is_active and r.min_amount > tot.today_total order by r.min_amount limit 1),
  first_m as (select min(min_amount) m from commission_rules r, me where r.company_id = me.company_id and r.period = 'monthly' and r.is_active),
  days as (select count(*) filter (where extract(isodow from g) < 7)::int as left_days
             from d, generate_series(d.today, (date_trunc('month', d.today) + interval '1 month - 1 day')::date, interval '1 day') g),
  streak as (select count(*)::int n from (select order_date from sales s, me where s.seller_id = me.id and s.is_active
             and s.order_date >= (select today from d) - 30 group by order_date) x)
  select case when exists (select 1 from me) then jsonb_build_object(
    'month_total', (select month_total from tot), 'today_total', (select today_total from tot),
    'next_month_min', (select min_amount from nm), 'next_month_prim', (select prim from nm),
    'next_month_kind', (select kind from nm), 'next_month_value', (select value from nm),
    'next_day_min', (select min_amount from nd), 'next_day_prim', (select prim from nd),
    'first_month_min', (select m from first_m), 'work_days_left', (select left_days from days),
    'sale_days_30', (select n from streak)) end;
$$;
grant execute on function public.my_prim_next() to authenticated;
