-- İndirim takibi: web sitesi liste fiyatları, ödeme bildiriminde indirim oranı, gün sonu ticari analizde indirim.
-- sale_list_price(company, ad) ayrıca uygulandı (sale_list_price migration'ı).

-- Ürün liste fiyatları (paketlerde sitedeki tekil fiyatların toplamı; sitede paket fiyatı yok)
update products p set list_price = sale_list_price(p.company_id,
       case when p.kind = 'package' then array_to_string(p.includes, ' + ') else p.name end)
 where p.company_id = '7d11b3ec-2a90-4714-beb6-d3fc88a7668b' and p.is_active;

-- Ödeme bildirimi: liste fiyatı ve indirim oranı; %20 ve üstü indirimde uyarı işareti
create or replace function notify_payment() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_cust text; v_seller text; v_src text; p record; v_lp numeric; v_disc numeric; v_name text; v_tag text := '';
begin
  if not new.is_active or new.order_date < ((now() at time zone 'Europe/Istanbul')::date - 1) then return new; end if;
  select full_name into v_cust from customers where id = new.customer_id;
  select full_name into v_seller from profiles where id = new.seller_id;
  select label into v_src from lookups where id = new.sale_source_id;
  v_name := coalesce(new.extra->>'training_package_name', new.extra->>'training_name');
  v_lp := sale_list_price(new.company_id, v_name);
  if v_lp is not null and v_lp > 0 then
    v_disc := round(100 * (1 - new.amount / v_lp), 1);
    if v_disc >= 20 then v_tag := ' ⚠️ %' || v_disc || ' indirim'; end if;
  end if;
  for p in select id from profiles where company_id = new.company_id and is_active and owner_alerts loop
    insert into notifications (company_id, user_id, customer_id, title, body, link, kind)
    values (new.company_id, p.id, new.customer_id,
            '💰 Ödeme geldi: ' || to_char(new.amount, 'FM999G999G990') || ' ₺' || v_tag,
            concat_ws(' · ', v_cust, nullif(v_seller, ''), v_name, v_src,
                      case when v_lp is not null then 'liste ' || to_char(v_lp, 'FM999G999G990') || ' ₺, indirim %' || greatest(v_disc, 0) end),
            '/satislar', 'odeme');
  end loop;
  return new;
exception when others then return new;
end $$;

-- İndirim analizi (30 gün): ürün, satışçı, toplam kayıp
create or replace function discount_stats(p_company uuid, p_day date, p_days int default 30) returns jsonb
language sql stable security definer set search_path = public as $$
  with s as (
    select s.amount, coalesce(nullif(trim(coalesce(s.extra->>'training_package_name', s.extra->>'training_name')), ''), 'Belirtilmemiş') urun,
           sale_list_price(s.company_id, coalesce(s.extra->>'training_package_name', s.extra->>'training_name')) lp,
           initcap(split_part(p.full_name, ' ', 1)) || coalesce(' ' || nullif(left(split_part(p.full_name, ' ', 2), 1), '') || '.', '') sat,
           upper(trim(coalesce(p.full_name, ''))) = 'WEB' web,
           (select count(*) from unnest(regexp_split_to_array(lower(coalesce(s.extra->>'training_package_name', s.extra->>'training_name', '')), '\s*(\+|,)\s*')) x where x <> '') bilesen
      from sales s left join profiles p on p.id = s.seller_id
     where s.company_id = p_company and s.is_active and s.order_date > p_day - p_days and s.order_date <= p_day)
  select jsonb_build_object(
    'donem_gun', p_days,
    'liste_fiyatlari', (select settings->'list_prices' from companies where id = p_company),
    'toplam', (select jsonb_build_object('satis', count(*), 'fiyati_eslesen', count(lp),
                 'liste_toplami', sum(lp), 'gercek_toplam', sum(amount) filter (where lp is not null),
                 'indirim_kaybi', round(sum(lp - amount) filter (where lp is not null)),
                 'ort_indirim_yuzde', round(100 * (1 - sum(amount) filter (where lp is not null) / nullif(sum(lp), 0)), 1),
                 'yuzde20_ustu_indirimli_satis', count(*) filter (where lp is not null and amount < lp * 0.8))
               from s where not web),
    'web_sitesinden_liste_fiyatina', (select jsonb_build_object('satis', count(*), 'ciro', coalesce(sum(amount), 0)) from s where web),
    'tekli_vs_paket', (select jsonb_agg(x) from (
        select case when bilesen > 1 then 'paket' else 'tekli' end tur, count(*) satis, round(avg(amount)) ort_tutar, round(avg(lp)) ort_liste,
               round(100 * (1 - sum(amount) / nullif(sum(lp), 0)), 1) indirim_yuzde
          from s where not web and lp is not null group by 1) x),
    'urun', (select jsonb_agg(x order by x.satis desc) from (
        select urun, count(*) satis, max(lp) liste, round(avg(amount)) ort_satis, round(100 * (1 - sum(amount) / nullif(sum(lp), 0)), 1) indirim_yuzde,
               round(sum(lp - amount)) kayip
          from s where not web group by urun) x),
    'satisci', (select jsonb_agg(x order by x.indirim_yuzde desc nulls last) from (
        select sat, count(*) satis, round(avg(amount)) ort_satis, round(100 * (1 - sum(amount) / nullif(sum(lp), 0)), 1) indirim_yuzde,
               round(sum(lp - amount)) kayip, count(*) filter (where amount < lp * 0.8) yuzde20_ustu
          from s where not web and lp is not null group by sat) x));
$$;
revoke execute on function discount_stats(uuid, date, int) from public, anon, authenticated;

-- discount_stats'a yorum notu ve eod_business_context'e indirim_30_gun eklendi (canlıda replace ile uygulandı):
--   'aciklama': liste fiyatı tanımı + Furkan Bey'in indirim görüşü, ticari tavsiyede indirim maddesi zorunlu
--   eod_business_context(...) -> 'indirim_30_gun', discount_stats(p_company, p_day, 30)
-- Satış koçu dili (companies.settings.coach_voice) "FİYAT VE İNDİRİM" ve "SİZİ ÇOK SEVİYORUZ AMA SONRA" bölümleriyle genişletildi.
