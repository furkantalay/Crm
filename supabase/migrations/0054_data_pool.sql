-- Havuz: işten ayrılan satışçılardaki, hiç atanmamış ve Excel arşivinden gelen; satın almamış aktif datalar.
-- Admin, yönetici (Merve) ve datacı (Selen) havuzdan aktif satışçılara toplu dağıtır. Önceki sahip not olarak saklanır.

create or replace function havuz_list(
  p_source text default null, p_owner text default null, p_type uuid default null,
  p_from date default null, p_to date default null, p_q text default null,
  p_order text default 'yeni', p_limit int default 100, p_offset int default 0)
returns table (id bigint, full_name text, city text, sector text, data_type text, status text,
               kaynak text, onceki text, applied_at timestamptz, last_action_at timestamptz,
               last_note text, ai_score int, total bigint)
language sql stable security definer set search_path = public as $$
  with base as (
    select c.*, p.full_name owner_name, coalesce(p.is_active, false) owner_active
    from customers c left join profiles p on p.id = c.assigned_to
    where c.company_id = current_company_id()
      and current_user_role() in ('admin','yonetici','dataci')
      and c.is_active
      and (c.assigned_to is null or not coalesce(p.is_active, false))
      and not exists (select 1 from sales s where s.customer_id = c.id and s.is_active)
  ), f as (
    select b.*, case when b.extra->>'kaynak' = 'excel_arsiv' and b.assigned_to is null then 'excel'
                     when b.assigned_to is null then 'atanmamis' else 'ayrilan' end src,
           case when b.assigned_to is not null then b.owner_name
                when b.extra->>'excel_agent' is not null then 'Excel: ' || (b.extra->>'excel_agent') end prev
    from base b
  )
  select f.id, f.full_name, f.city, f.sector, dt.label, st.label, f.src, f.prev,
         f.applied_at, f.last_action_at, f.last_note, ai.score, count(*) over ()
  from f
  left join lookups dt on dt.id = f.data_type_id
  left join lookups st on st.id = f.status_id
  left join customer_ai ai on ai.customer_id = f.id
  where (p_source is null or f.src = p_source)
    and (p_owner is null or f.prev = p_owner)
    and (p_type is null or f.data_type_id = p_type)
    and (p_from is null or coalesce(f.applied_at, f.created_at) >= p_from)
    and (p_to is null or coalesce(f.applied_at, f.created_at) < p_to + 1)
    and (p_q is null or f.full_name ilike '%' || p_q || '%' or f.sector ilike '%' || p_q || '%' or f.city ilike '%' || p_q || '%')
  order by case when p_order = 'puan' then coalesce(ai.score, 0) end desc nulls last,
           case when p_order = 'eski' then coalesce(f.applied_at, f.created_at) end asc,
           coalesce(f.applied_at, f.created_at) desc nulls last, f.id desc
  limit least(greatest(p_limit, 1), 2000) offset greatest(p_offset, 0);
$$;
revoke execute on function havuz_list(text, text, uuid, date, date, text, text, int, int) from public, anon;
grant execute on function havuz_list(text, text, uuid, date, date, text, text, int, int) to authenticated;

create or replace function havuz_summary() returns jsonb
language sql stable security definer set search_path = public as $$
  with b as (
    select c.id, c.assigned_to, c.extra, coalesce(c.applied_at, c.created_at) d, p.full_name owner_name
    from customers c left join profiles p on p.id = c.assigned_to
    where c.company_id = current_company_id() and current_user_role() in ('admin','yonetici','dataci')
      and c.is_active and (c.assigned_to is null or not coalesce(p.is_active, false))
      and not exists (select 1 from sales s where s.customer_id = c.id and s.is_active)
  ), k as (
    select *, case when extra->>'kaynak' = 'excel_arsiv' and assigned_to is null then 'excel'
                   when assigned_to is null then 'atanmamis' else 'ayrilan' end src,
           case when assigned_to is not null then owner_name
                when extra->>'excel_agent' is not null then 'Excel: ' || (extra->>'excel_agent') end prev
    from b)
  select jsonb_build_object(
    'toplam', (select count(*) from k),
    'kaynak', (select coalesce(jsonb_object_agg(src, n), '{}'::jsonb) from (select src, count(*) n from k group by 1) x),
    'yas', (select coalesce(jsonb_object_agg(y, n), '{}'::jsonb) from (
              select case when d >= now() - interval '90 days' then '0-3 ay' when d >= now() - interval '180 days' then '3-6 ay'
                          when d >= now() - interval '365 days' then '6-12 ay' else '12+ ay' end y, count(*) n from k group by 1) x),
    'onceki', (select coalesce(jsonb_agg(jsonb_build_object('ad', prev, 'n', n) order by n desc), '[]'::jsonb)
               from (select prev, count(*) n from k where prev is not null group by 1) x));
$$;
revoke execute on function havuz_summary() from public, anon;
grant execute on function havuz_summary() to authenticated;

-- Seçilen dataları seçilen satışçılara sırayla (eşit) dağıtır. Yalnız hâlâ havuzda olanlar atanır.
create or replace function havuz_assign(p_ids bigint[], p_sellers uuid[]) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); v_company uuid := current_company_id(); v_sellers uuid[]; i int := 0; c record;
        v_to uuid; v_prev text; v_counts jsonb := '{}'::jsonb; v_done int := 0; s record; v_name text;
begin
  if current_user_role() not in ('admin','yonetici','dataci') then raise exception 'Yetkiniz yok'; end if;
  if not coalesce((select (settings->>'pool_open')::boolean from companies where id = v_company), false) then
    raise exception 'Havuz dağıtımı eski CRM''den son aktarım tamamlanınca (30 Kasım akşamı) açılacak.'; end if;
  if coalesce(array_length(p_ids, 1), 0) = 0 then raise exception 'Data seçilmedi'; end if;
  if array_length(p_ids, 1) > 2000 then raise exception 'Tek seferde en çok 2.000 data dağıtılabilir'; end if;
  select array_agg(id order by full_name) into v_sellers from profiles
  where company_id = v_company and is_active and role = 'satisci' and id = any(p_sellers);
  if coalesce(array_length(v_sellers, 1), 0) = 0 then raise exception 'Aktif satışçı seçin'; end if;

  for c in
    select cu.id, cu.assigned_to, p.full_name owner_name, cu.extra
    from unnest(p_ids) with ordinality u(cid, ord)
    join customers cu on cu.id = u.cid and cu.company_id = v_company and cu.is_active
    left join profiles p on p.id = cu.assigned_to
    where (cu.assigned_to is null or not coalesce(p.is_active, false))
      and not exists (select 1 from sales sa where sa.customer_id = cu.id and sa.is_active)
    order by u.ord
    for update of cu
  loop
    v_to := v_sellers[(i % array_length(v_sellers, 1)) + 1];
    i := i + 1;
    v_prev := coalesce(c.owner_name, case when c.extra->>'excel_agent' is not null then 'Excel: ' || (c.extra->>'excel_agent') end, 'atanmamış');
    update customers set assigned_to = v_to, assigned_by = me, assigned_at = now(),
           extra = coalesce(extra, '{}'::jsonb) || jsonb_build_object('onceki_sahip', v_prev, 'havuzdan_at', now())
    where id = c.id;
    select full_name into v_name from profiles where id = v_to;
    insert into interactions (company_id, customer_id, user_id, channel, note, created_at)
    values (v_company, c.id, me, 'Havuz', 'Havuzdan ' || v_name || ' adlı satışçıya atandı (önceki: ' || v_prev || ')', now());
    v_counts := jsonb_set(v_counts, array[v_name], to_jsonb(coalesce((v_counts->>v_name)::int, 0) + 1));
    v_done := v_done + 1;
  end loop;

  for s in select key, value::int n from jsonb_each_text(v_counts) loop
    insert into notifications (company_id, user_id, title, body, link, kind)
    select v_company, p.id, '📥 Havuzdan ' || s.n || ' data atandı', 'Daha önce başka bir satışçıda ya da arşivde olan kişiler. Notlarına bakarak arayın.', '/datalar', 'gorev'
    from profiles p where p.company_id = v_company and p.full_name = s.key and p.is_active and p.role = 'satisci';
  end loop;
  return jsonb_build_object('atanan', v_done, 'atlanan', array_length(p_ids, 1) - v_done, 'dagilim', v_counts);
end $$;
revoke execute on function havuz_assign(bigint[], uuid[]) from public, anon;
grant execute on function havuz_assign(bigint[], uuid[]) to authenticated;

-- Excel arşivi (TÜM DATA) → havuz. Eski CRM'den SON aktarımdan SONRA bir kez çalıştırılır (yoksa çift kayıt olur).
create or replace function excel_archive_import(p_company uuid, p_dry boolean default true) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r record; v_id bigint; v_n int := 0; v_type uuid; a jsonb; L int;
        v_agent text; v_name text; v_email text; v_date text; v_city text; v_sector text; v_at timestamptz; m text[];
begin
  select id into v_type from lookups where company_id = p_company and category = 'data_type' and label = 'Eski Data';
  for r in
    select distinct on (f.phone_norm) f.phone_norm, f.cells, f.agent,
           count(*) over (partition by f.phone_norm) basvuru
    from funnel_rows f
    where f.company_id = p_company and f.phone_norm ~ '^5\d{9}$' and jsonb_typeof(f.cells) = 'array'
      and not exists (select 1 from customers c where c.company_id = p_company and c.phone_norm = f.phone_norm)
    order by f.phone_norm, f.id desc
  loop
    a := r.cells; L := jsonb_array_length(a);
    v_agent := null; v_name := null; v_email := null; v_date := null; v_city := null; v_sector := null;
    if L = 9 then v_agent := a->>0; v_name := a->>1; v_email := a->>3; v_date := a->>5; v_city := a->>6; v_sector := a->>8;
    elsif L = 8 then v_name := a->>0; v_email := a->>2; v_date := a->>4; v_city := a->>5; v_sector := a->>7;
    elsif L = 7 then v_agent := a->>0; v_name := a->>1; v_email := a->>3; v_date := a->>5; v_city := a->>6;
    elsif L = 6 then v_agent := a->>0; v_name := a->>1; v_email := a->>3; v_date := a->>5;
    elsif L = 5 then v_agent := a->>0; v_name := a->>1;
    else v_name := (select e from jsonb_array_elements_text(a) e where e !~ '\d{6,}' and trim(e) <> '' limit 1);
    end if;
    v_agent := nullif(upper(trim(coalesce(v_agent, r.agent, ''))), '');
    v_at := null;
    m := regexp_match(coalesce(v_date, ''), '(\d{1,2})[./](\d{1,2})[./](\d{4})\D*(\d{1,2})?:?(\d{2})?');
    if m is not null then
      begin
        v_at := make_timestamptz(m[3]::int, m[2]::int, m[1]::int, coalesce(m[4], '0')::int, coalesce(m[5], '0')::int, 0, 'Europe/Istanbul');
      exception when others then v_at := null; end;
    end if;
    v_n := v_n + 1;
    continue when p_dry;
    insert into customers (company_id, full_name, phone, phone_norm, email, city, sector, data_type_id,
                           applied_at, extra, is_active, created_at)
    values (p_company, coalesce(nullif(trim(v_name), ''), 'İsimsiz'), '90' || r.phone_norm, r.phone_norm,
            nullif(trim(coalesce(v_email, '')), ''), nullif(trim(coalesce(v_city, '')), ''), nullif(trim(coalesce(v_sector, '')), ''),
            v_type, v_at, jsonb_build_object('kaynak', 'excel_arsiv', 'excel_agent', v_agent, 'excel_basvuru', r.basvuru),
            true, now())
    returning id into v_id;
    insert into interactions (company_id, customer_id, user_id, channel, note, created_at)
    values (p_company, v_id, null, 'Excel',
            'Excel arşivinden (TÜM DATA) havuza aktarıldı' || coalesce('; ilk görüşen: ' || v_agent, '') ||
            case when r.basvuru > 1 then '; ' || r.basvuru || ' başvuru' else '' end, now());
    update funnel_rows set customer_id = v_id where company_id = p_company and phone_norm = r.phone_norm and customer_id is null;
  end loop;
  return jsonb_build_object('aktarilacak', v_n, 'deneme', p_dry);
end $$;
revoke execute on function excel_archive_import(uuid, boolean) from public, anon, authenticated;
