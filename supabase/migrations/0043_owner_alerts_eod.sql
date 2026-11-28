-- =====================================================================
-- PATRON BİLDİRİMLERİ
--  * Her ödemede (sales kaydı) "owner_alerts" açık kişilere ayrı "💰 Ödeme" bildirimi (kind = 'odeme', ayrı ses)
--  * Her akşam 20:30'da gün sonu raporu: giren data (türüne göre), aramalar, cevapsız, kapalı,
--    satış (data türüne göre), ciro, reklam harcaması, data başı maliyet, giderler, kâr
-- =====================================================================
alter table profiles add column if not exists owner_alerts boolean not null default false;
alter table notifications add column if not exists kind text not null default 'genel';

-- Günlük reklam harcaması (Meta senkronu ya da elle giriş)
create table if not exists ad_spend_daily (
  company_id uuid not null references companies(id),
  day        date not null,
  amount     numeric not null check (amount >= 0),
  source     text not null default 'elle',
  updated_at timestamptz not null default now(),
  primary key (company_id, day)
);
alter table ad_spend_daily enable row level security;
create policy ad_spend_read on ad_spend_daily for select to authenticated
  using (company_id = (select current_company_id()) and (select current_user_role()) in ('admin','yonetici'));
create policy ad_spend_write on ad_spend_daily for all to authenticated
  using (company_id = (select current_company_id()) and (select current_user_role()) = 'admin')
  with check (company_id = (select current_company_id()) and (select current_user_role()) = 'admin');

create table if not exists daily_reports (
  company_id uuid not null references companies(id),
  day        date not null,
  data       jsonb not null,
  created_at timestamptz not null default now(),
  primary key (company_id, day)
);
alter table daily_reports enable row level security;
create policy daily_reports_read on daily_reports for select to authenticated
  using (company_id = (select current_company_id()) and (select current_user_role()) = 'admin');

-- ---------- Ödeme bildirimi ----------
create or replace function notify_payment() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_cust text; v_seller text; v_src text; p record;
begin
  if not new.is_active or new.order_date < ((now() at time zone 'Europe/Istanbul')::date - 1) then return new; end if;
  select full_name into v_cust from customers where id = new.customer_id;
  select full_name into v_seller from profiles where id = new.seller_id;
  select label into v_src from lookups where id = new.sale_source_id;
  for p in select id from profiles where company_id = new.company_id and is_active and owner_alerts loop
    insert into notifications (company_id, user_id, customer_id, title, body, link, kind)
    values (new.company_id, p.id, new.customer_id,
            '💰 Ödeme geldi: ' || to_char(new.amount, 'FM999G999G990D00') || ' ₺',
            concat_ws(' · ', v_cust, nullif(v_seller, ''), v_src),
            '/satislar', 'odeme');
  end loop;
  return new;
exception when others then return new;
end $$;
revoke execute on function notify_payment() from public, anon, authenticated;
create or replace trigger trg_notify_payment after insert on sales for each row execute function notify_payment();

-- ---------- Gün sonu raporu ----------
create or replace function end_of_day_report(p_company uuid, p_day date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_from timestamptz := (p_day::timestamp at time zone 'Europe/Istanbul');
  v_to   timestamptz := ((p_day + 1)::timestamp at time zone 'Europe/Istanbul');
  v_settings jsonb := (select settings from companies where id = p_company);
  v_new int; v_old int; v_entries jsonb; v_sales jsonb;
  v_sale_n int; v_ciro numeric; v_net numeric; v_fee numeric;
  v_spend numeric; v_spend_src text; v_comm numeric; v_fixed numeric;
  v_calls int; v_called int; v_noans int; v_closed int; v_unreach int; v_notes int;
begin
  select coalesce(jsonb_object_agg(coalesce(t, 'Belirsiz'), n), '{}'::jsonb) into v_entries from (
    select dt.label t, count(*) n from customers c left join lookups dt on dt.id = c.data_type_id
     where c.company_id = p_company and c.created_at >= v_from and c.created_at < v_to group by 1) x;
  select count(*) filter (where coalesce(dt.label, '') <> 'Eski Data'), count(*) filter (where dt.label = 'Eski Data')
    into v_new, v_old
    from customers c left join lookups dt on dt.id = c.data_type_id
   where c.company_id = p_company and c.created_at >= v_from and c.created_at < v_to;

  select count(*), coalesce(sum(amount), 0), coalesce(sum(coalesce(net_amount, amount)), 0),
         coalesce(sum(greatest(amount - coalesce(net_amount, amount), 0)), 0)
    into v_sale_n, v_ciro, v_net, v_fee
    from sales where company_id = p_company and is_active and order_date = p_day;
  select coalesce(jsonb_object_agg(coalesce(t, 'Belirsiz'), jsonb_build_object('adet', n, 'tutar', tutar)), '{}'::jsonb) into v_sales from (
    select dt.label t, count(*) n, sum(s.amount) tutar from sales s left join lookups dt on dt.id = s.data_type_id
     where s.company_id = p_company and s.is_active and s.order_date = p_day group by 1) x;

  select count(*), count(distinct phone_norm), count(*) filter (where coalesce(duration_sec, 0) = 0)
    into v_calls, v_called, v_noans
    from call_logs where company_id = p_company and direction = 'out' and started_at >= v_from and started_at < v_to;
  select count(*), count(distinct i.customer_id) filter (where l.label = 'Ulaşılamadı'),
         count(distinct i.customer_id) filter (where i.note ilike '%kapal%')
    into v_notes, v_unreach, v_closed
    from interactions i left join lookups l on l.id = i.status_id
   where i.company_id = p_company and i.created_at >= v_from and i.created_at < v_to;

  select amount, source into v_spend, v_spend_src from ad_spend_daily where company_id = p_company and day = p_day;
  select coalesce(sum(commission), 0) into v_comm from v_commission_daily where company_id = p_company and day = p_day;
  v_fixed := round(coalesce((v_settings->>'monthly_fixed_cost')::numeric, 0)
             / extract(day from (date_trunc('month', p_day) + interval '1 month - 1 day'))::numeric, 2);

  return jsonb_build_object(
    'day', p_day,
    'giren_toplam', v_new + v_old, 'giren_yeni', v_new, 'giren_eski', v_old, 'giren_turler', v_entries,
    'arama_toplam', v_calls, 'aranan_kisi', v_called, 'cevapsiz_arama', v_noans,
    'ulasilamadi', v_unreach, 'kapali', v_closed, 'not_sayisi', v_notes,
    'satis_adet', v_sale_n, 'satis_turler', v_sales,
    'ciro', v_ciro, 'net_ciro', v_net,
    'reklam', v_spend, 'reklam_kaynak', v_spend_src,
    'data_basi_maliyet', case when v_spend is not null and v_new > 0 then round(v_spend / v_new, 2) end,
    'satis_basi_maliyet', case when v_spend is not null and v_sale_n > 0 then round(v_spend / v_sale_n, 2) end,
    'gider_reklam', coalesce(v_spend, 0), 'gider_prim', v_comm, 'gider_odeme_komisyonu', v_fee, 'gider_sabit', v_fixed,
    'gider_toplam', coalesce(v_spend, 0) + v_comm + v_fee + v_fixed,
    'kar', v_ciro - (coalesce(v_spend, 0) + v_comm + v_fee + v_fixed)
  );
end $$;
revoke execute on function end_of_day_report(uuid, date) from public, anon, authenticated;

create or replace function end_of_day_report_view(p_day date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if current_user_role() <> 'admin' then raise exception 'Yetkisiz'; end if;
  return end_of_day_report(current_company_id(), p_day);
end $$;
revoke execute on function end_of_day_report_view(date) from public, anon;
grant execute on function end_of_day_report_view(date) to authenticated;

create or replace function send_end_of_day_reports() returns int
language plpgsql security definer set search_path = public as $$
declare
  c record; p record; r jsonb; n int := 0; v_day date := (now() at time zone 'Europe/Istanbul')::date; b text;
  money text := 'FM999G999G990';
begin
  for c in select distinct company_id from profiles where owner_alerts and is_active loop
    r := end_of_day_report(c.company_id, v_day);
    insert into daily_reports (company_id, day, data) values (c.company_id, v_day, r)
      on conflict (company_id, day) do update set data = excluded.data, created_at = now();
    b := 'Giren data: ' || (r->>'giren_toplam') || ' (yeni ' || (r->>'giren_yeni') || ', eski ' || (r->>'giren_eski') || ')'
      || E'\nArama: ' || (r->>'arama_toplam') || ' (' || (r->>'aranan_kisi') || ' kişi) · cevapsız ' || (r->>'cevapsiz_arama')
      || ' · ulaşılamadı ' || (r->>'ulasilamadi') || ' · kapalı ' || (r->>'kapali')
      || E'\nSatış: ' || (r->>'satis_adet') || ' · ciro ' || to_char((r->>'ciro')::numeric, money) || ' ₺'
      || E'\nReklam: ' || coalesce(to_char((r->>'reklam')::numeric, money) || ' ₺', 'girilmedi')
      || coalesce(' · data başı ' || to_char((r->>'data_basi_maliyet')::numeric, money) || ' ₺', '')
      || E'\nGider: ' || to_char((r->>'gider_toplam')::numeric, money) || ' ₺ · Kâr: ' || to_char((r->>'kar')::numeric, money) || ' ₺';
    for p in select id from profiles where company_id = c.company_id and is_active and owner_alerts loop
      insert into notifications (company_id, user_id, title, body, link, kind)
      values (c.company_id, p.id, '📊 Gün sonu: ' || (r->>'satis_adet') || ' satış · ' || to_char((r->>'ciro')::numeric, money) || ' ₺', b, '/gun-sonu', 'rapor');
      n := n + 1;
    end loop;
  end loop;
  return n;
end $$;
revoke execute on function send_end_of_day_reports() from public, anon, authenticated;
select cron.schedule('end-of-day-report', '30 17 * * *', $$select public.send_end_of_day_reports()$$);

-- Bildirim türü (ses seçimi için): sabah listesi ve görev/zaman hatırlatmaları = 'program'
create or replace function notification_kind() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.kind = 'genel' and (new.link = '/sabah' or new.title like '⏰%' or new.title like '📌%') then new.kind := 'program'; end if;
  return new;
end $$;
create or replace trigger trg_notification_kind before insert on notifications for each row execute function notification_kind();
