-- Satılan eğitim adından web sitesi liste fiyatını hesaplar (paketlerde bileşenlerin liste toplamı).
create or replace function sale_list_price(p_company uuid, p_name text) returns numeric
language sql stable security definer set search_path = public as $$
  with lp as (select coalesce(settings->'list_prices', '{}'::jsonb) j from companies where id = p_company),
  n as (select lower(translate(coalesce(p_name, ''), 'İIŞĞÜÖÇı', 'iişğüöçi')) s)
  select nullif(
    case when n.s ~ '3''?\s*l[üu]' and n.s !~ '(meta|instagram|geo|yapay|yz)'
         then coalesce((lp.j->>'meta')::numeric,0) + coalesce((lp.j->>'instagram')::numeric,0) + coalesce((lp.j->>'geo')::numeric,0)
         else (case when n.s ~ 'meta' then coalesce((lp.j->>'meta')::numeric,0) else 0 end)
            + (case when n.s ~ 'instagram' then coalesce((lp.j->>'instagram')::numeric,0) else 0 end)
            + (case when n.s ~ 'geo' then coalesce((lp.j->>'geo')::numeric,0) else 0 end)
            + (case when n.s ~ '(yapay|\myz\M)' then coalesce((lp.j->>'yapay_zeka')::numeric,0) else 0 end)
    end, 0)
  from lp, n;
$$;
revoke execute on function sale_list_price(uuid, text) from public, anon;
grant execute on function sale_list_price(uuid, text) to authenticated;

update companies set settings = settings || jsonb_build_object('list_prices', jsonb_build_object(
  'meta', 23500, 'meta_ustu_cizili', 29500, 'instagram', 9499, 'geo', 9499, 'yapay_zeka', 11849,
  'kaynak', 'dijitalbiradam.com', 'guncelleme', '2026-11-29'))
where id = '7d11b3ec-2a90-4714-beb6-d3fc88a7668b';
