-- Sıcak liste: tek eğitim almış eski öğrencilere ikinci satış.
-- Her iş günü 09:50'de her satışçının listesi N kişiye tamamlanır (önce 30–60 gün önce alanlar, sonra eskiler, yeniden eskiye).
-- Müşteri teklif sonrası satın alırsa satış otomatik bu listeye yazılır ve patrona bildirilir.

create table if not exists upsell_offers (
  id bigserial primary key,
  company_id uuid not null references companies(id) on delete cascade,
  customer_id bigint not null references customers(id) on delete cascade,
  seller_id uuid references profiles(id),
  base_sale_id bigint references sales(id) on delete set null,
  last_order_date date,
  owned text[] not null default '{}',
  suggested text[] not null default '{}',
  status text not null default 'yeni' check (status in ('yeni','tekrar','olumsuz','satildi','ulasilamadi','bakilmadi')),
  attempts int not null default 0,
  callback_on date,
  last_note text,
  history jsonb not null default '[]'::jsonb,
  sale_id bigint references sales(id) on delete set null,
  sale_amount numeric,
  created_at timestamptz not null default now(),
  touched_at timestamptz,
  closed_at timestamptz
);
create index if not exists upsell_offers_seller on upsell_offers (company_id, seller_id, status);
create index if not exists upsell_offers_customer on upsell_offers (customer_id, created_at desc);
create unique index if not exists upsell_offers_one_open on upsell_offers (customer_id) where status in ('yeni','tekrar');

alter table upsell_offers enable row level security;
drop policy if exists upsell_read on upsell_offers;
create policy upsell_read on upsell_offers for select to authenticated using (
  company_id = (select current_company_id())
  and (seller_id = (select auth.uid()) or (select current_user_role()) in ('admin','yonetici')));

-- Müşterinin sahip olduğu eğitimler (iade edilmemiş satışlardan)
create or replace function upsell_owned(p_customer bigint) returns text[]
language sql stable security definer set search_path = public as $$
  with n as (
    select lower(translate(coalesce(extra->>'training_package_name', extra->>'training_name',''),'İIŞĞÜÖÇı','iişğüöçi')) s
    from sales where customer_id = p_customer and is_active and coalesce(iyzico_refunded,0) = 0),
  f as (select
    bool_or(s ~ 'meta' or (s ~ '3''?\s*l[üu]' and s !~ '(meta|instagram|geo|yapay|yz)')) m,
    bool_or(s ~ 'instagram' or (s ~ '3''?\s*l[üu]' and s !~ '(meta|instagram|geo|yapay|yz)')) i,
    bool_or(s ~ 'geo' or (s ~ '3''?\s*l[üu]' and s !~ '(meta|instagram|geo|yapay|yz)')) g,
    bool_or(s ~ '(yapay|\myz\M)') y from n)
  select array_remove(array[case when m then 'meta' end, case when i then 'instagram' end,
                            case when g then 'geo' end, case when y then 'yapay_zeka' end], null) from f;
$$;
revoke execute on function upsell_owned(bigint) from public, anon, authenticated;

-- Listeyi tamamla (cron). Dönen değer: oluşturulan teklif sayısı.
create or replace function upsell_refill(p_company uuid, p_force boolean default false) returns int
language plpgsql security definer set search_path = public as $$
declare
  cfg jsonb; v_n int; v_min int; v_today date := (now() at time zone 'Europe/Istanbul')::date;
  v_created int := 0; sp record; c record; v_need int; v_seller uuid; v_owned text[]; v_sugg text[];
begin
  select coalesce(settings->'upsell','{}'::jsonb) into cfg from companies where id = p_company;
  if coalesce((cfg->>'enabled')::boolean, false) is false then return 0; end if;
  if not p_force and cfg ? 'start_date' and v_today < (cfg->>'start_date')::date then return 0; end if;
  if not p_force and extract(isodow from v_today) = 7 then return 0; end if;
  v_n := coalesce((cfg->>'daily_per_seller')::int, 5);
  v_min := coalesce((cfg->>'min_days')::int, 30);

  -- Bakılmayanları kapat: yeni 7 gün, tekrar 14 gün dokunulmazsa
  update upsell_offers set status = 'bakilmadi', closed_at = now()
  where company_id = p_company and (
    (status = 'yeni' and created_at < now() - interval '7 days') or
    (status = 'tekrar' and coalesce(callback_on, (touched_at at time zone 'Europe/Istanbul')::date) < v_today - 14));

  create temp table if not exists _up_sellers (id uuid, open int) on commit drop;
  truncate _up_sellers;
  insert into _up_sellers
  select p.id, (select count(*) from upsell_offers o where o.seller_id = p.id and o.status = 'yeni')
  from profiles p where p.company_id = p_company and p.is_active and p.role = 'satisci'
    and upper(p.full_name) <> 'WEB' and p.full_name !~* 'emanet'
    and (not cfg ? 'exclude_sellers' or not (cfg->'exclude_sellers') ? p.id::text);
  if not exists (select 1 from _up_sellers) then return 0; end if;

  for c in
    with last_sale as (
      select distinct on (s.customer_id) s.customer_id, s.id sale_id, s.seller_id, s.order_date
      from sales s where s.company_id = p_company and s.is_active and s.customer_id is not null
      order by s.customer_id, s.order_date desc, s.id desc)
    select l.*, (v_today - l.order_date) days
    from last_sale l join customers cu on cu.id = l.customer_id
    where cu.phone_norm is not null and l.order_date <= v_today - v_min
      and not exists (select 1 from sales r where r.customer_id = l.customer_id and coalesce(r.iyzico_refunded,0) > 0)
      and not exists (select 1 from upsell_offers o where o.customer_id = l.customer_id
                      and (o.status in ('yeni','tekrar') or o.created_at > now() - interval '120 days'))
    order by case when v_today - l.order_date <= 60 then 0 else 1 end, l.order_date desc
    limit 500
  loop
    exit when not exists (select 1 from _up_sellers where open < v_n);
    v_owned := upsell_owned(c.customer_id);
    if coalesce(array_length(v_owned,1),0) <> 1 then continue; end if;  -- yalnız tek eğitim alanlar
    v_sugg := array(select x from unnest(array['instagram','geo','yapay_zeka','meta']) x where not x = any(v_owned))
              || array['reklam_yonetimi'];
    -- Önce satışı yapan satışçı (aktifse ve yeri varsa), yoksa en boş olan
    select id into v_seller from _up_sellers where id = c.seller_id and open < v_n;
    if v_seller is null then select id into v_seller from _up_sellers where open < v_n order by open, random() limit 1; end if;
    insert into upsell_offers (company_id, customer_id, seller_id, base_sale_id, last_order_date, owned, suggested)
    values (p_company, c.customer_id, v_seller, c.sale_id, c.order_date, v_owned, v_sugg)
    on conflict do nothing;
    if found then
      update _up_sellers set open = open + 1 where id = v_seller;
      v_created := v_created + 1;
    end if;
    v_seller := null;
  end loop;

  for sp in select u.id, u.open from _up_sellers u where u.open > 0 loop
    insert into notifications (company_id, user_id, title, body, link, kind)
    values (p_company, sp.id, '🔥 Sıcak liste: ' || sp.open || ' eski öğrenci',
            'Eğitim almış, memnun kişiler. Yeni eğitimleri ya da reklam yönetimini anlat; liste fiyatı geçerli.',
            '/sicak-liste', 'gorev');
  end loop;
  return v_created;
end $$;
revoke execute on function upsell_refill(uuid, boolean) from public, anon, authenticated;

create or replace function upsell_refill_all() returns void
language plpgsql security definer set search_path = public as $$
declare c record;
begin
  for c in select id from companies where coalesce((settings->'upsell'->>'enabled')::boolean, false) loop
    perform upsell_refill(c.id);
  end loop;
end $$;
revoke execute on function upsell_refill_all() from public, anon, authenticated;

-- Liste (satışçı kendi listesini, admin/yönetici hepsini görür)
create or replace function upsell_list(p_scope text default 'acik')
returns table (id bigint, customer_id bigint, full_name text, phone text, city text, sector text,
               seller text, seller_id uuid, base_seller text, last_order_date date, days int,
               owned text[], suggested text[], status text, attempts int, callback_on date,
               last_note text, history jsonb, sale_amount numeric, created_at timestamptz, closed_at timestamptz)
language sql stable security definer set search_path = public as $$
  select o.id, o.customer_id, cu.full_name, cu.phone, cu.city, cu.sector,
         sp.full_name, o.seller_id, bp.full_name, o.last_order_date,
         ((now() at time zone 'Europe/Istanbul')::date - o.last_order_date)::int,
         o.owned, o.suggested, o.status, o.attempts, o.callback_on, o.last_note, o.history, o.sale_amount,
         o.created_at, o.closed_at
  from upsell_offers o
  join customers cu on cu.id = o.customer_id
  left join profiles sp on sp.id = o.seller_id
  left join sales bs on bs.id = o.base_sale_id
  left join profiles bp on bp.id = bs.seller_id
  where o.company_id = current_company_id()
    and (o.seller_id = auth.uid() or current_user_role() in ('admin','yonetici'))
    and case when p_scope = 'acik' then o.status in ('yeni','tekrar')
             else o.closed_at > now() - interval '30 days' end
  order by (o.status = 'tekrar' and o.callback_on <= (now() at time zone 'Europe/Istanbul')::date) desc,
           o.status = 'yeni' desc, o.last_order_date desc
  limit 300;
$$;
revoke execute on function upsell_list(text) from public, anon;
grant execute on function upsell_list(text) to authenticated;

-- Satışçının işlemi: ulasilamadi | ilgileniyor (tekrar ara) | olumsuz
create or replace function upsell_act(p_id bigint, p_action text, p_note text default null, p_callback date default null)
returns text language plpgsql security definer set search_path = public as $$
declare o upsell_offers%rowtype; me uuid := auth.uid(); v_note text := nullif(trim(coalesce(p_note,'')), '');
        v_today date := (now() at time zone 'Europe/Istanbul')::date;
begin
  select * into o from upsell_offers where id = p_id and company_id = current_company_id() for update;
  if not found then raise exception 'Kayıt bulunamadı'; end if;
  if o.seller_id is distinct from me and current_user_role() not in ('admin','yonetici') then
    raise exception 'Bu kişi sizin listenizde değil'; end if;
  if o.status not in ('yeni','tekrar') then raise exception 'Bu kayıt kapanmış'; end if;

  if p_action = 'ulasilamadi' then
    update upsell_offers set attempts = attempts + 1, touched_at = now(),
      status = case when attempts + 1 >= 3 then 'ulasilamadi' else 'tekrar' end,
      closed_at = case when attempts + 1 >= 3 then now() end,
      callback_on = case when attempts + 1 >= 3 then null else v_today + 1 end,
      last_note = coalesce(v_note, last_note),
      history = history || jsonb_build_array(jsonb_build_object('at', now(), 'by', me, 'a', 'Ulaşılamadı', 'note', v_note))
    where id = p_id;
    return case when o.attempts + 1 >= 3 then 'Üç denemede ulaşılamadı, listeden çıktı.' else 'Yarın tekrar listende olacak.' end;
  elsif p_action = 'ilgileniyor' then
    if v_note is null or length(v_note) < 5 then raise exception 'Ne konuştuğunuzu kısaca yazın.'; end if;
    update upsell_offers set status = 'tekrar', touched_at = now(), attempts = attempts + 1,
      callback_on = coalesce(p_callback, v_today + 2), last_note = v_note,
      history = history || jsonb_build_array(jsonb_build_object('at', now(), 'by', me, 'a', 'İlgileniyor', 'note', v_note, 'cb', coalesce(p_callback, v_today + 2)))
    where id = p_id;
    return 'Kaydedildi, ' || to_char(coalesce(p_callback, v_today + 2), 'DD.MM') || ' günü tekrar listende.';
  elsif p_action = 'olumsuz' then
    if v_note is null or length(v_note) < 5 then raise exception 'Neden almadığını yazın (bu bilgi ürün ve fiyat kararlarında kullanılıyor).'; end if;
    update upsell_offers set status = 'olumsuz', touched_at = now(), closed_at = now(), attempts = attempts + 1, last_note = v_note,
      history = history || jsonb_build_array(jsonb_build_object('at', now(), 'by', me, 'a', 'Olumsuz', 'note', v_note))
    where id = p_id;
    return 'Kapatıldı.';
  end if;
  raise exception 'Geçersiz işlem';
end $$;
revoke execute on function upsell_act(bigint, text, text, date) from public, anon;
grant execute on function upsell_act(bigint, text, text, date) to authenticated;

-- Satış girilince: açık teklif ya da son 45 günde kapanmış teklif varsa satışı ona yaz
create or replace function upsell_on_sale() returns trigger
language plpgsql security definer set search_path = public as $$
declare o upsell_offers%rowtype; v_cust text; v_seller text; p record;
begin
  if not new.is_active or new.customer_id is null then return new; end if;
  select * into o from upsell_offers
  where customer_id = new.customer_id and status <> 'satildi'
    and (status in ('yeni','tekrar') or closed_at > now() - interval '45 days')
    and created_at <= new.created_at
  order by created_at desc limit 1;
  if not found then return new; end if;
  update upsell_offers set status = 'satildi', sale_id = new.id, sale_amount = new.amount,
    closed_at = now(), touched_at = now(),
    history = history || jsonb_build_array(jsonb_build_object('at', now(), 'a', 'Satış', 'amount', new.amount))
  where id = o.id;
  select full_name into v_cust from customers where id = new.customer_id;
  select full_name into v_seller from profiles where id = new.seller_id;
  for p in select id from profiles where company_id = new.company_id and is_active and owner_alerts loop
    insert into notifications (company_id, user_id, customer_id, title, body, link, kind)
    values (new.company_id, p.id, new.customer_id,
            '♻️ Eski öğrenciye ikinci satış: ' || to_char(new.amount, 'FM999G999G990') || ' ₺',
            concat_ws(' · ', v_cust, v_seller, coalesce(new.extra->>'training_package_name', new.extra->>'training_name')),
            '/sicak-liste', 'odeme');
  end loop;
  return new;
end $$;
drop trigger if exists upsell_on_sale on sales;
create trigger upsell_on_sale after insert on sales for each row execute function upsell_on_sale();

-- Özet (sayfa ve gün sonu için)
create or replace function upsell_stats(p_days int default 30)
returns jsonb language sql stable security definer set search_path = public as $$
  with o as (select * from upsell_offers where company_id = current_company_id()
             and created_at > now() - make_interval(days => p_days)
             and current_user_role() in ('admin','yonetici'))
  select jsonb_build_object(
    'verilen', (select count(*) from o),
    'acik', (select count(*) from o where status in ('yeni','tekrar')),
    'konusulan', (select count(*) from o where status in ('tekrar','olumsuz','satildi') and attempts > 0 or status = 'satildi'),
    'satildi', (select count(*) from o where status = 'satildi'),
    'ciro', (select coalesce(sum(sale_amount),0) from o where status = 'satildi'),
    'olumsuz', (select count(*) from o where status = 'olumsuz'),
    'bakilmadi', (select count(*) from o where status = 'bakilmadi'),
    'havuz', (select count(*) from (select s.customer_id from sales s
                where s.company_id = current_company_id() and s.is_active and s.customer_id is not null
                  and current_user_role() in ('admin','yonetici')
                  and not exists (select 1 from upsell_offers u where u.customer_id = s.customer_id)
                group by s.customer_id
                having max(s.order_date) <= (now() at time zone 'Europe/Istanbul')::date - 30
                   and bool_and(coalesce(s.iyzico_refunded,0) = 0)) h
              where coalesce(array_length(upsell_owned(h.customer_id),1),0) = 1),
    'satisci', (select coalesce(jsonb_agg(x order by x->>'ad'), '[]'::jsonb) from (
       select jsonb_build_object('ad', p.full_name, 'verilen', count(*),
         'bakilmadi', count(*) filter (where o.status = 'bakilmadi'),
         'olumsuz', count(*) filter (where o.status = 'olumsuz'),
         'satildi', count(*) filter (where o.status = 'satildi'),
         'ciro', coalesce(sum(o.sale_amount) filter (where o.status = 'satildi'),0)) x
       from o join profiles p on p.id = o.seller_id group by p.full_name) t),
    'olumsuz_nedenler', (select coalesce(jsonb_agg(last_note), '[]'::jsonb) from (
       select last_note from o where status = 'olumsuz' order by closed_at desc limit 15) t));
$$;
revoke execute on function upsell_stats(int) from public, anon;
grant execute on function upsell_stats(int) to authenticated;

update companies set settings = settings || jsonb_build_object('upsell', jsonb_build_object(
  'enabled', true, 'start_date', '2026-12-02', 'daily_per_seller', 5, 'min_days', 30))
where id = '7d11b3ec-2a90-4714-beb6-d3fc88a7668b';

select cron.unschedule('upsell-refill') where exists (select 1 from cron.job where jobname = 'upsell-refill');
select cron.schedule('upsell-refill', '50 6 * * 1-6', 'select public.upsell_refill_all()');
