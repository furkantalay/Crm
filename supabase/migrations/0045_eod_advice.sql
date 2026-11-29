-- Gün sonu raporuna kanıta dayalı tavsiyeler: bağlam SQL'de hesaplanır, yorum yapay zekâda.
alter table daily_reports add column if not exists advice jsonb;

create or replace function eod_advice_context(p_company uuid, p_day date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_from timestamptz := (p_day::timestamp at time zone 'Europe/Istanbul');
  v_to   timestamptz := ((p_day + 1)::timestamp at time zone 'Europe/Istanbul');
  v_14   timestamptz := ((p_day - 14)::timestamp at time zone 'Europe/Istanbul');
  v_hist jsonb; v_avg jsonb; v_sellers jsonb; v_types jsonb; v_backlog jsonb; v_tasks jsonb; v_hours jsonb;
begin
  -- Son 14 günün günlük özeti (bugün hariç) ve ortalaması
  select coalesce(jsonb_agg(jsonb_build_object('gun', d, 'giren', r->'giren_toplam', 'arama', r->'arama_toplam',
           'cevapsiz', r->'cevapsiz_arama', 'satis', r->'satis_adet', 'ciro', r->'ciro', 'reklam', r->'reklam',
           'reklam_kaynak', r->'reklam_kaynak', 'kar', r->'kar') order by d), '[]'::jsonb)
    into v_hist
    from (select d::date d, end_of_day_report(p_company, d::date) r
            from generate_series(p_day - 14, p_day - 1, interval '1 day') d
           where extract(isodow from d) <> 7) x;
  select jsonb_build_object(
      'gun_sayisi', count(*),
      'giren', round(avg((e->>'giren')::numeric), 1), 'arama', round(avg((e->>'arama')::numeric), 1),
      'cevapsiz', round(avg((e->>'cevapsiz')::numeric), 1), 'satis', round(avg((e->>'satis')::numeric), 2),
      'ciro', round(avg((e->>'ciro')::numeric)), 'kar', round(avg((e->>'kar')::numeric)),
      'aktif_gun', count(*) filter (where (e->>'arama')::int > 0 or (e->>'satis')::int > 0))
    into v_avg from jsonb_array_elements(v_hist) e;

  -- Satışçı bazında bugün ve son 14 gün
  select coalesce(jsonb_agg(s order by (s->>'bugun_satis')::numeric desc, (s->>'bugun_arama')::int desc), '[]'::jsonb) into v_sellers from (
    select jsonb_build_object(
      'ad', initcap(split_part(p.full_name, ' ', 1)) || coalesce(' ' || nullif(left(split_part(p.full_name, ' ', 2), 1), '') || '.', ''),
      'bugun_arama', (select count(*) from call_logs where user_id = p.id and direction = 'out' and started_at >= v_from and started_at < v_to),
      'bugun_konusma_dk', (select round(coalesce(sum(duration_sec), 0) / 60.0) from call_logs where user_id = p.id and direction = 'out' and started_at >= v_from and started_at < v_to),
      'bugun_cevapsiz', (select count(*) from call_logs where user_id = p.id and direction = 'out' and coalesce(duration_sec, 0) = 0 and started_at >= v_from and started_at < v_to),
      'bugun_not', (select count(*) from interactions where user_id = p.id and created_at >= v_from and created_at < v_to),
      'bugun_satis', (select count(*) from sales where seller_id = p.id and is_active and order_date = p_day),
      'bugun_ciro', (select coalesce(sum(amount), 0) from sales where seller_id = p.id and is_active and order_date = p_day),
      'ilk_arama_saati', (select to_char(min(started_at) at time zone 'Europe/Istanbul', 'HH24:MI') from call_logs where user_id = p.id and direction = 'out' and started_at >= v_from and started_at < v_to),
      'son14_atanan_dokunulmamis', (select count(*) from customers where assigned_to = p.id and is_active and first_touch_at is null and assigned_at >= v_14),
      'bugun_atanan_dokunulmamis', (select count(*) from customers where assigned_to = p.id and is_active and first_touch_at is null and assigned_at >= v_from),
      'gecmis_geri_arama', (select count(distinct i.customer_id) from interactions i
                              where i.user_id = p.id and i.next_followup_at < v_to and i.next_followup_at >= v_14
                                and not exists (select 1 from interactions j where j.customer_id = i.customer_id and j.created_at > i.created_at)),
      'son14_arama', (select count(*) from call_logs where user_id = p.id and direction = 'out' and started_at >= v_14 and started_at < v_from),
      'son14_aranan_kisi', (select count(distinct phone_norm) from call_logs where user_id = p.id and direction = 'out' and started_at >= v_14 and started_at < v_from),
      'son14_satis', (select count(*) from sales where seller_id = p.id and is_active and order_date >= p_day - 14 and order_date < p_day),
      'son14_ciro', (select coalesce(sum(amount), 0) from sales where seller_id = p.id and is_active and order_date >= p_day - 14 and order_date < p_day)
    ) s
    from profiles p where p.company_id = p_company and p.is_active and p.role = 'satisci' and upper(trim(p.full_name)) <> 'WEB') x;

  -- Data türüne göre son 30 gün: giren ve o datalardan satış
  select coalesce(jsonb_agg(jsonb_build_object('tur', t, 'giren', g, 'satisa_donen', s,
           'donusum_yuzde', case when g > 0 then round(100.0 * s / g, 1) end) order by g desc), '[]'::jsonb)
    into v_types from (
    select coalesce(dt.label, 'Belirsiz') t, count(*) g,
           count(*) filter (where exists (select 1 from sales sa where sa.customer_id = c.id and sa.is_active)) s
      from customers c left join lookups dt on dt.id = c.data_type_id
     where c.company_id = p_company and c.created_at >= ((p_day - 30)::timestamp at time zone 'Europe/Istanbul') and c.created_at < v_to
     group by 1) y;

  -- Bekleyen iş yükü
  select jsonb_build_object(
    'bugun_gelen_hic_aranmayan', (select count(*) from customers where company_id = p_company and is_active and first_touch_at is null and created_at >= v_from and created_at < v_to),
    'kimseye_atanmamis_yeni', (select count(*) from customers where company_id = p_company and is_active and assigned_to is null and created_at >= v_14),
    'ilk_dokunus_ort_dk_bugun', (select round(avg(extract(epoch from (first_touch_at - created_at)) / 60)) from customers
                                  where company_id = p_company and created_at >= v_from and created_at < v_to and first_touch_at is not null),
    'ilk_dokunus_ort_dk_14gun', (select round(avg(extract(epoch from (first_touch_at - created_at)) / 60)) from customers
                                  where company_id = p_company and created_at >= v_14 and created_at < v_from and first_touch_at is not null)
  ) into v_backlog;

  -- Saatlere göre arama ve cevaplanma (son 14 gün) — en iyi arama saatleri
  select coalesce(jsonb_agg(jsonb_build_object('saat', hh, 'arama', n, 'cevaplanma_yuzde', round(100.0 * a / nullif(n, 0)))
           order by hh), '[]'::jsonb)
    into v_hours from (
    select extract(hour from started_at at time zone 'Europe/Istanbul')::int hh, count(*) n,
           count(*) filter (where coalesce(duration_sec, 0) > 0) a
      from call_logs where company_id = p_company and direction = 'out' and started_at >= v_14 and started_at < v_to
     group by 1 having count(*) >= 10) z;

  select jsonb_build_object(
    'acik_takipli', count(*) filter (where nag_minutes is not null),
    'geciken', count(*) filter (where due_at < now()),
    'bugun_tamamlanan', (select count(*) from tasks where company_id = p_company and status = 'yapildi' and done_at >= v_from and done_at < v_to))
    into v_tasks from tasks where company_id = p_company and status = 'acik';

  return jsonb_build_object(
    'gun', p_day, 'rapor_gunu_adi', (array['Pazartesi','Salı','Çarşamba','Perşembe','Cuma','Cumartesi','Pazar'])[extract(isodow from p_day)::int],
    'sonraki_is_gunu', case when extract(isodow from p_day) = 6 then p_day + 2 else p_day + 1 end,
    'sonraki_is_gunu_adi', case when extract(isodow from p_day) = 6 then 'Pazartesi' else (array['Pazartesi','Salı','Çarşamba','Perşembe','Cuma','Cumartesi','Pazar'])[extract(isodow from p_day + 1)::int] end,
    'mesai', (select settings->'speed'->>'start' || '-' || (settings->'speed'->>'end') from companies where id = p_company) || ', pazar kapalı',
    'bugun', end_of_day_report(p_company, p_day) - 'day',
    'son_14_gun_ortalama', v_avg, 'son_14_gun', v_hist,
    'satiscilar', v_sellers, 'data_turleri_30_gun', v_types,
    'bekleyen', v_backlog, 'arama_saatleri_14_gun', v_hours, 'gorevler', v_tasks,
    'aylik_sabit_gider', (select settings->'monthly_fixed_cost' from companies where id = p_company));
end $$;
revoke execute on function eod_advice_context(uuid, date) from public, anon, authenticated;

-- Gün sonu: rapor bildirimi gider, ardından tavsiye üretimi tetiklenir.
create or replace function send_end_of_day_reports() returns integer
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
      || case when r->>'reklam_kaynak' = 'tahmini' then ' (tahmini)' else '' end
      || coalesce(' · data başı ' || to_char((r->>'data_basi_maliyet')::numeric, money) || ' ₺', '')
      || E'\nGider: ' || to_char((r->>'gider_toplam')::numeric, money) || ' ₺ · Kâr: ' || to_char((r->>'kar')::numeric, money) || ' ₺'
      || E'\n🧭 Tavsiyeler birazdan geliyor.';
    for p in select id from profiles where company_id = c.company_id and is_active and owner_alerts loop
      insert into notifications (company_id, user_id, title, body, link, kind)
      values (c.company_id, p.id, '📊 Gün sonu: ' || (r->>'satis_adet') || ' satış · ' || to_char((r->>'ciro')::numeric, money) || ' ₺', b, '/gun-sonu', 'rapor');
      n := n + 1;
    end loop;
    perform net.http_post(
      url := 'https://unlcqrfaawhqzkgwzdbu.supabase.co/functions/v1/ai',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-sync-token', (select token from sync_control where name = 'ai')),
      body := jsonb_build_object('action', 'eod_advice', 'company_id', c.company_id, 'day', v_day),
      timeout_milliseconds := 120000);
  end loop;
  return n;
end $$;

-- Yapay zekânın ürettiği tavsiyeyi kaydeder ve rapor alıcılarına bildirir (yalnız service role).
create or replace function eod_advice_save(p_company uuid, p_day date, p_advice jsonb, p_notify boolean default true) returns int
language plpgsql security definer set search_path = public as $$
declare p record; n int := 0; b text;
begin
  update daily_reports set advice = p_advice where company_id = p_company and day = p_day;
  if not p_notify then return 0; end if;
  select string_agg(i || ') ' || (e->>'baslik') || E'\n   ' || (e->>'yapilacak'), E'\n' order by i)
    into b from jsonb_array_elements(p_advice->'tavsiyeler') with ordinality as t(e, i);
  b := coalesce(nullif(p_advice->>'genel', '') || E'\n\n', '') || coalesce(b, '');
  for p in select id from profiles where company_id = p_company and is_active and owner_alerts loop
    insert into notifications (company_id, user_id, title, body, link, kind)
    values (p_company, p.id, '🧭 Yarın için tavsiyeler', b, '/gun-sonu?gun=' || p_day, 'rapor');
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function eod_advice_save(uuid, date, jsonb, boolean) from public, anon, authenticated;
