-- Gün sonu tavsiyelerine ticari/ekonomik bağlam: ay içi kârlılık, başabaş, ürün karması, ödeme, maliyet yapısı, reklam verimi.
create or replace function eod_business_context(p_company uuid, p_day date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  s jsonb := (select settings from companies where id = p_company);
  v_fixed numeric := coalesce((s->>'monthly_fixed_cost')::numeric, 0);
  v_adbud numeric := coalesce((s->>'monthly_ad_budget_estimate')::numeric, 0);
  m0 date := date_trunc('month', p_day)::date;
  m_days int := extract(day from (date_trunc('month', p_day) + interval '1 month - 1 day'))::int;
  el int := extract(day from p_day)::int;
  wd_el int; wd_all int;
  pm0 date := (date_trunc('month', p_day) - interval '1 month')::date;
  pm_end date := least((pm0 + (el - 1)), (m0 - 1));
  v_mtd jsonb; v_prev jsonb; v_months jsonb; v_products jsonb; v_pay jsonb; v_refund jsonb;
  v_margin numeric; v_avg_basket numeric; v_avg_month_ciro numeric; v_sellers jsonb; v_ads jsonb;
begin
  select count(*) filter (where extract(isodow from d) <> 7 and d <= p_day), count(*) filter (where extract(isodow from d) <> 7)
    into wd_el, wd_all from generate_series(m0, (m0 + m_days - 1), interval '1 day') d;

  -- Dönem özeti üreten yardımcı ifade (ay içi ve geçen ayın aynı dönemi)
  with per as (
    select 'mtd' k, m0 a, p_day b union all select 'prev', pm0, pm_end
  ), x as (
    select per.k,
      (select count(*) from sales where company_id = p_company and is_active and order_date between per.a and per.b) adet,
      (select coalesce(sum(amount), 0) from sales where company_id = p_company and is_active and order_date between per.a and per.b) ciro,
      (select coalesce(sum(greatest(amount - coalesce(net_amount, amount), 0)), 0) from sales where company_id = p_company and is_active and order_date between per.a and per.b) komisyon,
      (select coalesce(sum(commission), 0) from v_commission_daily where company_id = p_company and day between per.a and per.b) prim,
      (select coalesce(sum(amount), 0) from ad_spend_daily where company_id = p_company and day between per.a and per.b) reklam_girilen,
      (select count(*) from ad_spend_daily where company_id = p_company and day between per.a and per.b) reklam_gun,
      (select count(*) from customers where company_id = p_company and created_at >= (per.a::timestamp at time zone 'Europe/Istanbul') and created_at < ((per.b + 1)::timestamp at time zone 'Europe/Istanbul')) data,
      (per.b - per.a + 1) gun
    from per
  )
  select jsonb_object_agg(k, jsonb_build_object(
      'gun', gun, 'satis', adet, 'ciro', ciro, 'ort_sepet', case when adet > 0 then round(ciro / adet) end,
      'odeme_komisyonu', komisyon, 'prim', prim, 'giren_data', data,
      'reklam', round(reklam_girilen + (gun - reklam_gun) * v_adbud / m_days),
      'reklam_tahmini_gun', gun - reklam_gun,
      'sabit_gider_payi', round(v_fixed * gun / m_days),
      'kar', round(ciro - komisyon - prim - (reklam_girilen + (gun - reklam_gun) * v_adbud / m_days) - v_fixed * gun / m_days),
      'donusum_yuzde', case when data > 0 then round(100.0 * adet / data, 1) end))
    into v_mtd from x;
  v_prev := v_mtd->'prev'; v_mtd := v_mtd->'mtd';

  -- Son 6 ay
  select coalesce(jsonb_agg(jsonb_build_object('ay', m, 'satis', n, 'ciro', c, 'ort_sepet', round(c / nullif(n, 0))) order by m), '[]'::jsonb)
    into v_months from (
    select to_char(order_date, 'YYYY-MM') m, count(*) n, sum(amount) c from sales
     where company_id = p_company and is_active and order_date >= (m0 - interval '6 months') and order_date <= p_day group by 1) y;
  select round(avg(c)) into v_avg_month_ciro from (
    select sum(amount) c from sales where company_id = p_company and is_active
       and order_date >= (m0 - interval '3 months') and order_date < m0 group by date_trunc('month', order_date)) z;

  -- Ürün karması (90 gün)
  select coalesce(jsonb_agg(jsonb_build_object('urun', u, 'satis', n, 'ciro', c, 'ort_fiyat', round(c / n),
           'ciro_payi_yuzde', sh) order by c desc), '[]'::jsonb)
    into v_products from (
    select u, n, c, round(100.0 * c / nullif(sum(c) over (), 0), 1) sh from (
      select coalesce(nullif(trim(coalesce(extra->>'training_package_name', extra->>'training_name')), ''), 'Belirtilmemiş') u, count(*) n, sum(amount) c
        from sales where company_id = p_company and is_active and order_date > p_day - 90 and order_date <= p_day group by 1) g
     order by c desc limit 10) y;

  -- Ödeme şekli ve komisyon (90 gün)
  select coalesce(jsonb_agg(jsonb_build_object('odeme', o, 'satis', n, 'ciro', c, 'ort_taksit', t,
           'komisyon_yuzde', round(100.0 * f / nullif(c, 0), 2)) order by c desc), '[]'::jsonb)
    into v_pay from (
    select coalesce(pm.label, 'Belirsiz') || ' / ' || coalesce(src.label, '?') o, count(*) n, sum(s2.amount) c,
           round(avg(nullif(s2.installments, 0)), 1) t, sum(greatest(s2.amount - coalesce(s2.net_amount, s2.amount), 0)) f
      from sales s2 left join lookups pm on pm.id = s2.payment_method_id left join lookups src on src.id = s2.sale_source_id
     where s2.company_id = p_company and s2.is_active and s2.order_date > p_day - 90 and s2.order_date <= p_day group by 1) y;

  select jsonb_build_object('iade_adet', count(*) filter (where coalesce(iyzico_refunded, 0) > 0), 'iptal_edilen_satis', count(*) filter (where not is_active),
                            'toplam_satis', count(*), 'iade_tutar', coalesce(sum(iyzico_refunded), 0))
    into v_refund from sales where company_id = p_company and order_date > p_day - 90 and order_date <= p_day;

  -- Brüt marj (90 gün): ciro − ödeme komisyonu − prim
  select round(100.0 * (sum(amount) - sum(greatest(amount - coalesce(net_amount, amount), 0))
              - coalesce((select sum(commission) from v_commission_daily where company_id = p_company and day > p_day - 90 and day <= p_day), 0))
              / nullif(sum(amount), 0), 1),
         round(avg(amount))
    into v_margin, v_avg_basket
    from sales where company_id = p_company and is_active and order_date > p_day - 90 and order_date <= p_day;

  -- Satışçı ekonomisi (30 gün)
  select coalesce(jsonb_agg(jsonb_build_object('ad', ad, 'satis', n, 'ciro', c, 'ort_sepet', round(c / nullif(n, 0)), 'prim', pr,
           'prim_ciro_yuzde', round(100.0 * pr / nullif(c, 0), 1)) order by c desc), '[]'::jsonb)
    into v_sellers from (
    select initcap(split_part(p.full_name, ' ', 1)) || coalesce(' ' || nullif(left(split_part(p.full_name, ' ', 2), 1), '') || '.', '') ad,
           (select count(*) from sales where seller_id = p.id and is_active and order_date > p_day - 30 and order_date <= p_day) n,
           (select coalesce(sum(amount), 0) from sales where seller_id = p.id and is_active and order_date > p_day - 30 and order_date <= p_day) c,
           (select coalesce(sum(commission), 0) from v_commission_daily where seller_id = p.id and day > p_day - 30 and day <= p_day) pr
      from profiles p where p.company_id = p_company and p.is_active and p.role = 'satisci' and upper(trim(p.full_name)) <> 'WEB') y where n > 0;

  -- Reklam verimi (ay içi; reklam kısmen tahmini olabilir)
  v_ads := jsonb_build_object(
    'reklam_ciro_orani_yuzde', round(100.0 * (v_mtd->>'reklam')::numeric / nullif((v_mtd->>'ciro')::numeric, 0), 1),
    'roas', round((v_mtd->>'ciro')::numeric / nullif((v_mtd->>'reklam')::numeric, 0), 2),
    'data_basi_reklam', round((v_mtd->>'reklam')::numeric / nullif((v_mtd->>'giren_data')::numeric, 0)),
    'satis_basi_reklam', round((v_mtd->>'reklam')::numeric / nullif((v_mtd->>'satis')::numeric, 0)),
    'reklam_tamamen_tahmini', (v_mtd->>'reklam_tahmini_gun')::int = (v_mtd->>'gun')::int);

  return jsonb_build_object(
    'ay', to_char(p_day, 'YYYY-MM'), 'ayin_gecen_is_gunu', wd_el, 'aydaki_is_gunu', wd_all,
    'ay_ici', v_mtd, 'gecen_ay_ayni_donem', v_prev,
    'ay_sonu_ciro_tahmini', case when wd_el > 0 then round((v_mtd->>'ciro')::numeric / wd_el * wd_all) end,
    'son_3_tam_ay_ort_ciro', v_avg_month_ciro, 'son_6_ay', v_months,
    'brut_marj_yuzde_90_gun', v_margin, 'ort_sepet_90_gun', v_avg_basket,
    'basabas', jsonb_build_object(
      'aylik_sabit_gider', v_fixed, 'aylik_reklam_butcesi', v_adbud,
      'gereken_aylik_ciro', case when v_margin > 0 then round((v_fixed + v_adbud) / (v_margin / 100)) end,
      'gereken_gunluk_satis', case when v_margin > 0 and v_avg_basket > 0 and wd_all > 0
                                   then round((v_fixed + v_adbud) / (v_margin / 100) / v_avg_basket / wd_all, 1) end),
    'maliyet_kalemleri', (select coalesce(jsonb_agg(jsonb_build_object('kalem', e->>'ad', 'aylik', (e->>'tutar')::numeric,
                            'son3ay_ort_ciroya_orani_yuzde', round(100.0 * (e->>'tutar')::numeric / nullif(v_avg_month_ciro, 0), 1))), '[]'::jsonb)
                          from jsonb_array_elements(coalesce(s->'monthly_fixed_items', '[]'::jsonb)) e),
    'urun_karmasi_90_gun', v_products, 'odeme_90_gun', v_pay, 'iade_iptal_90_gun', v_refund,
    'satisci_ekonomisi_30_gun', v_sellers, 'reklam_verimi_ay_ici', v_ads,
    'urun_fiyat_listesi_girili', exists (select 1 from products where company_id = p_company and is_active and list_price is not null));
end $$;
revoke execute on function eod_business_context(uuid, date) from public, anon, authenticated;

-- Bildirim metnine ticari tavsiyeleri de ekle
create or replace function eod_advice_save(p_company uuid, p_day date, p_advice jsonb, p_notify boolean default true) returns int
language plpgsql security definer set search_path = public as $$
declare p record; n int := 0; b text; t text;
begin
  update daily_reports set advice = p_advice where company_id = p_company and day = p_day;
  if not p_notify then return 0; end if;
  select string_agg(i || ') ' || (e->>'baslik') || E'\n   ' || (e->>'yapilacak'), E'\n' order by i)
    into b from jsonb_array_elements(coalesce(p_advice->'tavsiyeler', '[]'::jsonb)) with ordinality as x(e, i);
  select string_agg('• ' || (e->>'baslik') || E'\n   ' || (e->>'yapilacak'), E'\n' order by i)
    into t from jsonb_array_elements(coalesce(p_advice->'ticari', '[]'::jsonb)) with ordinality as x(e, i);
  b := coalesce(nullif(p_advice->>'genel', '') || E'\n\n', '') || coalesce(b, '')
       || coalesce(E'\n\n💼 Ticari:\n' || t, '');
  for p in select id from profiles where company_id = p_company and is_active and owner_alerts loop
    insert into notifications (company_id, user_id, title, body, link, kind)
    values (p_company, p.id, '🧭 Yarın için tavsiyeler', b, '/gun-sonu?gun=' || p_day, 'rapor');
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function eod_advice_save(uuid, date, jsonb, boolean) from public, anon, authenticated;
