-- 30 Kasım ekip geri bildirimleri (Furkan Bey'in listesi):
--  1) Hız alarmı 15 dk (satışçı) / 30 dk (yönetici); toplu atamalarda (havuz, toplu dağıtım) alarm çalmaz.
--  2) Ödeme bağlantısı: satışçı istediği tutarı yazar; eğitimin alt tutarının altındaysa bağlantı yönetici onayına düşer.
--  3) Dekont: isim farkı kabul edilir (uyuşmazlık değil). Dekontsuz havale satışı uygulamada engellenir.
--  4) Memnuniyet: "Eğitime başlamadı" → 15 gün sonra tekrar listeye düşer (notta yazarsa da algılanır).
--  5) Havuz: her iş günü 09:55'te her aktif satışçıya 5 data otomatik.
--  6) Fatura bilgisi: satışçı girer, datacıya (Selen) "fatura kes" bildirimi gider, kesilince satışçıya haber.
--  7) Görevler: alan kişi tikler, veren kişiye teyit bildirimi gider; veren teyit eder ya da geri açar.
--  (0058a: alter type satisfaction_status add value 'baslamadi')

-- ---------------------------------------------------------------- 1) Hız alarmı
update companies set settings = jsonb_set(coalesce(settings, '{}'::jsonb), '{speed}',
  coalesce(settings->'speed', '{}'::jsonb) || '{"seller_min":15,"manager_min":30}'::jsonb)
 where slug = 'dijitalbiradam';

create or replace function public.speed_alerts()
 returns integer language plpgsql security definer set search_path to 'public' as $function$
declare r record; v_min int; n int := 0;
begin
  for r in
    select c.id, c.company_id, c.full_name, c.assigned_to, c.assigned_at, c.speed_alert, p.full_name as seller,
           coalesce((co.settings->'speed'->>'seller_min')::int, 15) as seller_min,
           coalesce((co.settings->'speed'->>'manager_min')::int, 30) as manager_min
      from customers c
      join profiles p on p.id = c.assigned_to
      join companies co on co.id = c.company_id
     where c.first_touch_at is null and c.assigned_at is not null and c.is_active
       and c.assigned_at > now() - interval '4 days' and c.speed_alert < 2
  loop
    -- Toplu atama (aynı satışçıya ±1 dk içinde 3+ data): hız alarmı yok
    if (select count(*) from customers x where x.assigned_to = r.assigned_to and x.id <> r.id
          and x.assigned_at between r.assigned_at - interval '1 minute' and r.assigned_at + interval '1 minute') >= 2 then
      update customers set speed_alert = 2 where id = r.id;
      continue;
    end if;
    v_min := work_minutes_since(r.company_id, r.assigned_at);
    if v_min >= r.manager_min and r.speed_alert < 2 then
      insert into notifications (company_id, user_id, customer_id, title, body, link)
      select r.company_id, m.id, r.id, '🚨 ' || r.manager_min || ' dakikadır aranmadı: ' || r.full_name,
             r.seller || ' · ' || v_min || ' dk (mesai içi)', '/datalar/' || r.id
        from profiles m where m.company_id = r.company_id and m.is_active and m.role in ('admin','yonetici');
      update customers set speed_alert = 2 where id = r.id;
      n := n + 1;
    elsif v_min >= r.seller_min and r.speed_alert < 1 then
      insert into notifications (company_id, user_id, customer_id, title, body, link)
      values (r.company_id, r.assigned_to, r.id, '⏰ Hemen ara: ' || r.full_name,
              v_min || ' dakikadır aranmadı. ' || r.manager_min || '. dakikada yöneticiye bildirilecek.', '/datalar/' || r.id);
      update customers set speed_alert = 1 where id = r.id;
      n := n + 1;
    end if;
  end loop;
  return n;
end $function$;

-- Havuzdan elle dağıtım: alarm kapalı
do $$ begin
  execute replace(pg_get_functiondef('public.havuz_assign(bigint[], uuid[])'::regprocedure),
    'where id = c.id;
    select full_name into v_name',
    'where id = c.id;
    update customers set speed_alert = 2 where id = c.id;
    select full_name into v_name');
end $$;

-- ---------------------------------------------------------------- 5) Havuz: günlük otomatik dağıtım
create or replace function public.havuz_daily(p_company uuid) returns int
language plpgsql security definer set search_path = public as $$
declare v_n int; s record; c record; v_prev text; v_total int := 0; v_got int;
begin
  if not coalesce((select (settings->>'pool_open')::boolean from companies where id = p_company), false) then return 0; end if;
  v_n := coalesce((select (settings->>'pool_daily')::int from companies where id = p_company), 5);
  if v_n <= 0 then return 0; end if;
  for s in select p.id, p.full_name from profiles p where p.id in (select active_sellers(p_company)) order by random() loop
    v_got := 0;
    for c in
      select cu.id, pr.full_name owner_name, cu.extra
      from customers cu left join profiles pr on pr.id = cu.assigned_to
      where cu.company_id = p_company and cu.is_active
        and (cu.assigned_to is null or not coalesce(pr.is_active, false))
        and not exists (select 1 from sales sa where sa.customer_id = cu.id and sa.is_active)
      order by (cu.extra->>'kaynak' = 'excel_arsiv') nulls first, coalesce(cu.applied_at, cu.created_at) desc nulls last, cu.id desc
      limit v_n
      for update of cu skip locked
    loop
      v_prev := coalesce(c.owner_name, case when c.extra->>'excel_agent' is not null then 'Excel: ' || (c.extra->>'excel_agent') end, 'atanmamış');
      update customers set assigned_to = s.id, assigned_at = now(),
             extra = coalesce(extra, '{}'::jsonb) || jsonb_build_object('onceki_sahip', v_prev, 'havuzdan_at', now(), 'havuz_gunluk', true)
       where id = c.id;
      update customers set speed_alert = 2 where id = c.id;
      insert into interactions (company_id, customer_id, user_id, channel, note, created_at)
      values (p_company, c.id, null, 'Havuz', 'Günlük havuz dağıtımı: ' || s.full_name || ' adlı satışçıya atandı (önceki: ' || v_prev || ')', now());
      v_got := v_got + 1;
    end loop;
    if v_got > 0 then
      insert into notifications (company_id, user_id, title, body, link, kind)
      values (p_company, s.id, '📥 Havuzdan bugün ' || v_got || ' data', 'Daha önce başka bir satışçıda ya da arşivde olan kişiler. Notlarına bakarak arayın.', '/datalar', 'gorev');
    end if;
    v_total := v_total + v_got;
  end loop;
  return v_total;
end $$;
revoke execute on function public.havuz_daily(uuid) from public, anon, authenticated;

create or replace function public.havuz_daily_all() returns void
language plpgsql security definer set search_path = public as $$
declare co record;
begin
  for co in select id from companies where coalesce((settings->>'pool_open')::boolean, false) loop
    perform havuz_daily(co.id);
  end loop;
end $$;
revoke execute on function public.havuz_daily_all() from public, anon, authenticated;
select cron.schedule('havuz-daily', '55 6 * * 1-6', 'select public.havuz_daily_all()');
update companies set settings = settings || '{"pool_daily":5}'::jsonb where slug = 'dijitalbiradam';

-- ---------------------------------------------------------------- 2) Ödeme bağlantısı alt tutarı + onay
alter table products add column if not exists min_price numeric(12,2);

create or replace function public.link_floor(p_company uuid, p_products uuid[]) returns numeric
language sql stable security definer set search_path = public as $$
  select sum(min_price) from products where company_id = p_company and id = any(coalesce(p_products, '{}')) and min_price > 0;
$$;
grant execute on function public.link_floor(uuid, uuid[]) to authenticated;

create table if not exists public.payment_link_requests (
  id bigint generated always as identity primary key,
  company_id uuid not null references companies(id),
  customer_id bigint not null references customers(id),
  requested_by uuid not null references profiles(id),
  provider text not null default 'iyzico',
  currency text not null default 'TRY',
  amount numeric(12,2) not null,
  product_ids uuid[] not null default '{}',
  description text,
  floor numeric(12,2),
  reason text,
  status text not null default 'bekliyor' check (status in ('bekliyor','onaylandi','reddedildi')),
  decided_by uuid references profiles(id),
  decided_at timestamptz,
  decision_note text,
  link_id bigint references payment_links(id),
  created_at timestamptz not null default now()
);
create index if not exists plr_open on payment_link_requests (company_id, status, created_at desc);
alter table payment_link_requests enable row level security;
drop policy if exists plr_read on payment_link_requests;
create policy plr_read on payment_link_requests for select to authenticated
  using (company_id = (select current_company_id()) and ((select is_staff()) or (select is_analyst()) or requested_by = (select auth.uid())));
drop policy if exists plr_insert on payment_link_requests;
create policy plr_insert on payment_link_requests for insert to authenticated
  with check (company_id = (select current_company_id()) and requested_by = (select auth.uid()) and status = 'bekliyor');
drop policy if exists plr_decide on payment_link_requests;
create policy plr_decide on payment_link_requests for update to authenticated
  using (company_id = (select current_company_id()) and (select current_user_role()) in ('admin','yonetici'))
  with check (company_id = (select current_company_id()));

create or replace function public.plr_notify() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_cust text; v_who text;
begin
  select full_name into v_cust from customers where id = new.customer_id;
  select full_name into v_who from profiles where id = new.requested_by;
  if tg_op = 'INSERT' then
    insert into notifications (company_id, user_id, customer_id, title, body, link, kind)
    select new.company_id, p.id, new.customer_id,
           '🟠 Onay bekleyen ödeme bağlantısı: ' || to_char(new.amount, 'FM999G999G990') || ' ₺',
           concat_ws(' · ', v_who, v_cust, 'alt tutar ' || to_char(new.floor, 'FM999G999G990') || ' ₺', new.reason),
           '/odeme-onay', 'gorev'
      from profiles p where p.company_id = new.company_id and p.is_active
       and (p.role = 'yonetici' or (p.role = 'admin' and p.owner_alerts));
  elsif new.status <> old.status and new.status in ('onaylandi','reddedildi') then
    insert into notifications (company_id, user_id, customer_id, title, body, link, kind)
    values (new.company_id, new.requested_by, new.customer_id,
            case when new.status = 'onaylandi' then '✅ Ödeme bağlantısı onaylandı: ' else '❌ Ödeme bağlantısı onaylanmadı: ' end || v_cust,
            concat_ws(' · ', to_char(new.amount, 'FM999G999G990') || ' ₺', new.decision_note,
                      case when new.status = 'onaylandi' then 'Bağlantı müşteri sayfasında hazır.' end),
            '/datalar/' || new.customer_id, 'gorev');
  end if;
  return new;
end $$;
drop trigger if exists trg_plr_notify on payment_link_requests;
create trigger trg_plr_notify after insert or update of status on payment_link_requests
  for each row execute function plr_notify();

-- Satışçı alt tutarın altında doğrudan bağlantı oluşturamasın (veritabanı güvencesi)
create or replace function public.payment_link_floor_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_floor numeric; v_role text;
begin
  select role::text into v_role from profiles where id = new.created_by;
  if v_role is distinct from 'satisci' or coalesce(new.currency, 'TRY') <> 'TRY' then return new; end if;
  v_floor := link_floor(new.company_id, new.product_ids);
  if v_floor is not null and new.amount < v_floor then
    raise exception 'ALT_TUTAR: Bu tutar alt tutarın (% ₺) altında, yönetici onayı gerekir.', to_char(v_floor, 'FM999G999G990');
  end if;
  return new;
end $$;
drop trigger if exists trg_payment_link_floor on payment_links;
create trigger trg_payment_link_floor before insert on payment_links
  for each row execute function payment_link_floor_guard();

-- ---------------------------------------------------------------- 3) Dekont: isim farkı kabul
do $$ begin
  execute replace(pg_get_functiondef('public.receipt_check_save(bigint, text, jsonb)'::regprocedure),
    'update payment_receipts set check_status = v_status',
    'if v_res->>''ozet'' like ''%Gönderen adı müşteri adından farklı%'' then
    v_res := jsonb_set(v_res, ''{ozet}'', to_jsonb(replace(v_res->>''ozet'', ''Gönderen adı müşteri adından farklı (başkası ödemiş olabilir)'',
             ''Gönderen farklı kişi (kabul edilir)'')));
  end if;
  update payment_receipts set check_status = v_status');
end $$;

-- ---------------------------------------------------------------- 4) Memnuniyet: eğitime başlamadı
do $$ begin
  execute replace(pg_get_functiondef('public.satisfaction_before()'::regprocedure),
    'if new.status = ''ulasilamadi'' and old.status is distinct from ''ulasilamadi'' then',
    'if new.note is distinct from old.note and new.status in (''bekliyor'',''arandi'',''ulasilamadi'')
     and new.note ~* ''(ba[sş]la(m[ae]d|mam|yamad)|ba[sş]lamad|ba[sş]lam[ıi][sş] de[gğ]il|izlemeye ba[sş]lamad)'' then
    new.status := ''baslamadi'';
  end if;
  if new.status = ''baslamadi'' and old.status is distinct from ''baslamadi'' then
    new.due_on := v_today + coalesce((cfg->>''not_started_days'')::int, 15);
  end if;
  if new.status = ''ulasilamadi'' and old.status is distinct from ''ulasilamadi'' then');
end $$;
update companies set settings = jsonb_set(settings, '{satisfaction}', coalesce(settings->'satisfaction', '{}'::jsonb) || '{"not_started_days":15}'::jsonb)
 where slug = 'dijitalbiradam';

do $$ declare f text; begin
  foreach f in array array['satisfaction_morning','satisfaction_nudge','satisfaction_report'] loop
    perform 1 from pg_proc where proname = f;
    if found then
      execute (select replace(pg_get_functiondef(p.oid), 'in (''bekliyor'',''ulasilamadi'')', 'in (''bekliyor'',''ulasilamadi'',''baslamadi'')')
                 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = f limit 1);
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------- 6) Fatura bilgisi
create table if not exists public.invoice_requests (
  id bigint generated always as identity primary key,
  company_id uuid not null references companies(id),
  customer_id bigint not null references customers(id),
  sale_id bigint references sales(id),
  kind text not null default 'bireysel' check (kind in ('bireysel','kurumsal')),
  title text not null,
  tax_no text,
  tax_office text,
  address text,
  email text,
  note text,
  status text not null default 'bekliyor' check (status in ('bekliyor','kesildi','iptal')),
  invoice_no text,
  created_by uuid not null references profiles(id),
  created_at timestamptz not null default now(),
  issued_by uuid references profiles(id),
  issued_at timestamptz
);
create index if not exists invoice_open on invoice_requests (company_id, status, created_at desc);
alter table invoice_requests enable row level security;
drop policy if exists inv_read on invoice_requests;
create policy inv_read on invoice_requests for select to authenticated
  using (company_id = (select current_company_id()) and ((select is_staff()) or (select is_analyst()) or created_by = (select auth.uid())
         or exists (select 1 from customers c where c.id = customer_id and c.assigned_to = (select auth.uid()))));
drop policy if exists inv_insert on invoice_requests;
create policy inv_insert on invoice_requests for insert to authenticated
  with check (company_id = (select current_company_id()) and created_by = (select auth.uid()) and status = 'bekliyor'
              and ((select is_staff()) or exists (select 1 from customers c where c.id = customer_id and c.assigned_to = (select auth.uid()))));
drop policy if exists inv_update on invoice_requests;
create policy inv_update on invoice_requests for update to authenticated
  using (company_id = (select current_company_id()) and ((select current_user_role()) in ('admin','yonetici','dataci')
         or (created_by = (select auth.uid()) and status = 'bekliyor')))
  with check (company_id = (select current_company_id()));

create or replace function public.invoice_notify() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_cust text; v_who text;
begin
  select full_name into v_cust from customers where id = new.customer_id;
  if tg_op = 'INSERT' then
    select full_name into v_who from profiles where id = new.created_by;
    insert into notifications (company_id, user_id, customer_id, title, body, link, kind)
    select new.company_id, p.id, new.customer_id, '🧾 Fatura kesilecek: ' || v_cust,
           concat_ws(' · ', v_who, case when new.kind = 'kurumsal' then 'Kurumsal' else 'Bireysel' end, new.title),
           '/faturalar', 'gorev'
      from profiles p where p.company_id = new.company_id and p.is_active and p.role = 'dataci';
  elsif new.status = 'kesildi' and old.status is distinct from 'kesildi' then
    insert into notifications (company_id, user_id, customer_id, title, body, link, kind)
    values (new.company_id, new.created_by, new.customer_id, '✅ Fatura kesildi: ' || v_cust,
            coalesce('Fatura no: ' || new.invoice_no, 'Fatura kesildi.'), '/datalar/' || new.customer_id, 'gorev');
  end if;
  return new;
end $$;
drop trigger if exists trg_invoice_notify on invoice_requests;
create trigger trg_invoice_notify after insert or update of status on invoice_requests
  for each row execute function invoice_notify();

-- ---------------------------------------------------------------- 7) Görev: tik + teyit
alter table tasks add column if not exists confirmed_at timestamptz;
alter table tasks add column if not exists confirmed_by uuid references profiles(id);

create or replace function public.task_set_status(p_id bigint, p_status text, p_note text default null)
 returns void language plpgsql security definer set search_path to 'public' as $function$
declare t tasks%rowtype; me uuid := auth.uid(); v_name text; v_note text := nullif(trim(p_note), '');
  v_creator_admin boolean; v_is_creator boolean; v_is_assignee boolean; v_link text;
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
         last_reminded_at = case when p_status = 'acik' then null else last_reminded_at end,
         remind_count = case when p_status = 'acik' then 0 else remind_count end
   where id = p_id;
  if p_status = 'yapildi' and not v_is_creator then
    select full_name into v_name from profiles where id = me;
    select case when role in ('admin','yonetici','analist') then '/asistan' else '/gorevler' end into v_link from profiles where id = t.created_by;
    insert into notifications (company_id, user_id, customer_id, title, body, link, kind)
    values (t.company_id, t.created_by, t.customer_id, '☑️ ' || v_name || ' tikledi: ' || t.title,
            concat_ws(' · ', 'Görev yapıldı mı? Teyit edin.', 'Not: ' || v_note), v_link, 'gorev');
  end if;
end $function$;

create or replace function public.task_confirm(p_id bigint, p_ok boolean, p_note text default null)
 returns void language plpgsql security definer set search_path = public as $$
declare t tasks%rowtype; me uuid := auth.uid(); v_name text;
begin
  select * into t from tasks where id = p_id and company_id = current_company_id();
  if not found then raise exception 'Görev bulunamadı'; end if;
  if t.created_by <> me and not (current_user_role() = 'admin' and not exists (select 1 from profiles where id = t.created_by and role = 'admin')) then
    raise exception 'Yalnız görevi veren teyit edebilir';
  end if;
  if t.status <> 'yapildi' then raise exception 'Görev henüz tiklenmedi'; end if;
  select full_name into v_name from profiles where id = me;
  if p_ok then
    update tasks set confirmed_at = now(), confirmed_by = me where id = p_id;
    if t.assignee is not null and t.assignee <> me then
      insert into notifications (company_id, user_id, customer_id, title, body, link, kind)
      values (t.company_id, t.assignee, t.customer_id, '✔️ Teyit edildi: ' || t.title, v_name || ' görevin yapıldığını onayladı.', '/gorevler', 'gorev');
    end if;
  else
    update tasks set status = 'acik', done_at = null, confirmed_at = null, confirmed_by = null,
           last_reminded_at = null, remind_count = 0,
           updates = coalesce(updates, '[]'::jsonb) || jsonb_build_array(jsonb_build_object('at', now(), 'note', '↩️ ' || v_name || ': yapılmamış, geri açıldı' || coalesce(' — ' || nullif(trim(p_note), ''), '')))
     where id = p_id;
    if t.assignee is not null and t.assignee <> me then
      insert into notifications (company_id, user_id, customer_id, title, body, link, kind)
      values (t.company_id, t.assignee, t.customer_id, '↩️ Görev geri açıldı: ' || t.title,
              coalesce(nullif(trim(p_note), ''), v_name || ' görevin henüz yapılmadığını belirtti.'), '/gorevler', 'gorev');
    end if;
  end if;
end $$;
grant execute on function public.task_confirm(bigint, boolean, text) to authenticated;

-- Sabah listesinde tiklenen ama teyit bekleyenler de görünsün
create or replace function public.morning_brief_items(p_user uuid)
 returns jsonb language sql stable security definer set search_path to 'public' as $function$
  select jsonb_build_object(
    'mine', coalesce((
      select jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'due_at', t.due_at,
               'note', t.assignee is null, 'late', t.due_at < now(),
               'from', case when t.created_by <> p_user then (select full_name from profiles where id = t.created_by) end)
             order by (t.due_at is null), t.due_at, t.created_at)
      from tasks t
      where t.status = 'acik' and (t.assignee = p_user or (t.assignee is null and t.created_by = p_user))), '[]'::jsonb),
    'given_late', coalesce((
      select jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'due_at', t.due_at,
               'who', (select full_name from profiles where id = t.assignee)) order by t.due_at)
      from tasks t
      where t.status = 'acik' and t.created_by = p_user and t.assignee is not null and t.assignee <> p_user
        and t.due_at < now()), '[]'::jsonb),
    'to_confirm', coalesce((
      select jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'done_at', t.done_at,
               'who', (select full_name from profiles where id = t.assignee)) order by t.done_at)
      from tasks t
      where t.status = 'yapildi' and t.confirmed_at is null and t.created_by = p_user and t.assignee is not null and t.assignee <> p_user), '[]'::jsonb),
    'given_open', (select count(*) from tasks t where t.status = 'acik' and t.created_by = p_user
                     and t.assignee is not null and t.assignee <> p_user)
  )
$function$;

-- (0058b) Sabah listesi canlı: tiklenen iş listeden düşer
create or replace function public.my_brief_items() returns jsonb
language sql stable security definer set search_path = public as $$ select morning_brief_items(auth.uid()) $$;
revoke execute on function public.my_brief_items() from public, anon;
grant execute on function public.my_brief_items() to authenticated;

-- CRM eksikleri sohbet grubu (Furkan, Merve, Selen) elle açıldı: chat_rooms "🛠️ CRM eksikleri".
