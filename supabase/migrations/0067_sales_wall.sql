-- Satış duvarı: biri satış yapınca diğer satışçılara bildirim; satışçılar tepki (emoji) ve tebrik mesajı bırakabilir.
create table if not exists public.sale_cheers (
  id bigint generated always as identity primary key,
  company_id uuid not null references companies(id) on delete cascade,
  sale_id bigint not null references sales(id) on delete cascade,
  user_id uuid not null references profiles(id),
  emoji text,
  message text,
  created_at timestamptz not null default now(),
  check (emoji is not null or message is not null),
  check (message is null or length(message) <= 200)
);
create unique index if not exists sale_cheers_emoji_once on sale_cheers (sale_id, user_id, emoji) where emoji is not null and message is null;
create index if not exists sale_cheers_sale on sale_cheers (sale_id);
alter table sale_cheers enable row level security;
drop policy if exists sc_read on sale_cheers;
create policy sc_read on sale_cheers for select to authenticated using (company_id = (select current_company_id()));
-- yazma yalnız RPC ile

-- Satış duyurusu: satıcı hariç tüm aktif satışçılara
create or replace function public.announce_sale() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_role text; v_name text; v_prod text; v_d date := (now() at time zone 'Europe/Istanbul')::date;
begin
  if not new.is_active or new.legacy_id is not null or new.order_date < v_d - 1 then return new; end if;
  select role::text, full_name into v_role, v_name from profiles where id = new.seller_id;
  if v_role is distinct from 'satisci' or upper(v_name) = 'WEB' then return new; end if;
  v_prod := nullif(new.extra->>'training_name', '');
  insert into notifications (company_id, user_id, title, body, link, kind)
  select new.company_id, p.id, '🔔 ' || initcap(split_part(v_name, ' ', 1)) || ' satış yaptı!',
         concat_ws(' · ', v_prod, 'Tebrik etmek için dokun 👏'), '/satis-duvari?s=' || new.id, 'satis_duyuru'
    from profiles p
   where p.company_id = new.company_id and p.is_active and p.role = 'satisci' and p.id <> new.seller_id
     and upper(p.full_name) <> 'WEB';
  return new;
exception when others then return new;
end $$;
drop trigger if exists sales_announce on sales;
create trigger sales_announce after insert on sales for each row execute function announce_sale();

-- Duvar akışı (ürün adları sale_products üzerinden; müşteri adı ve tutar gösterilmez)
create or replace function public.sales_wall(p_days int default 7)
returns table (sale_id bigint, seller_id uuid, seller_name text, products text, sold_at timestamptz, order_date date,
               cheers jsonb, messages jsonb, my_emojis text[])
language sql stable security definer set search_path = public as $$
  select s.id, s.seller_id, p.full_name,
         coalesce((select string_agg(pr.name, ', ') from sale_products sp join products pr on pr.id = sp.product_id where sp.sale_id = s.id),
                  nullif(s.extra->>'training_name', '')),
         s.created_at, s.order_date,
         coalesce((select jsonb_object_agg(e, n) from (select emoji e, count(*) n from sale_cheers c where c.sale_id = s.id and c.message is null group by emoji) x), '{}'::jsonb),
         coalesce((select jsonb_agg(jsonb_build_object('who', u.full_name, 'text', c.message, 'at', c.created_at) order by c.created_at)
                     from sale_cheers c join profiles u on u.id = c.user_id where c.sale_id = s.id and c.message is not null), '[]'::jsonb),
         coalesce((select array_agg(c.emoji) from sale_cheers c where c.sale_id = s.id and c.user_id = auth.uid() and c.message is null), '{}')
    from sales s join profiles p on p.id = s.seller_id
   where s.company_id = (select current_company_id()) and s.is_active
     and p.role = 'satisci' and upper(p.full_name) <> 'WEB'
     and s.order_date >= (now() at time zone 'Europe/Istanbul')::date - greatest(1, least(p_days, 60))
   order by s.created_at desc
   limit 200;
$$;
revoke execute on function public.sales_wall(int) from public, anon;
grant execute on function public.sales_wall(int) to authenticated;

-- Tepki ver / geri al (emoji) ya da tebrik mesajı yaz; satıcıya bildirim
create or replace function public.sale_cheer(p_sale bigint, p_emoji text default null, p_message text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s record; v_me text; v_removed int := 0; v_msg text := nullif(trim(p_message), '');
begin
  select sa.id, sa.company_id, sa.seller_id into s from sales sa
   where sa.id = p_sale and sa.company_id = (select current_company_id()) and sa.is_active;
  if not found then raise exception 'BULUNAMADI'; end if;
  if p_emoji is not null and p_emoji not in ('👏','🔥','🎉','💪','🏆','❤️') then raise exception 'EMOJI'; end if;
  if v_msg is null and p_emoji is null then raise exception 'BOS'; end if;
  select full_name into v_me from profiles where id = auth.uid();
  if v_msg is null then
    delete from sale_cheers where sale_id = p_sale and user_id = auth.uid() and emoji = p_emoji and message is null;
    get diagnostics v_removed = row_count;
    if v_removed > 0 then return jsonb_build_object('durum', 'kaldirildi'); end if;
  end if;
  insert into sale_cheers (company_id, sale_id, user_id, emoji, message) values (s.company_id, p_sale, auth.uid(), p_emoji, left(v_msg, 200));
  if s.seller_id <> auth.uid() then
    insert into notifications (company_id, user_id, title, body, link, kind)
    values (s.company_id, s.seller_id,
            coalesce(p_emoji, '💬') || ' ' || initcap(split_part(v_me, ' ', 1)) || ' seni tebrik etti!',
            coalesce(v_msg, 'Satışına tepki verdi'), '/satis-duvari?s=' || p_sale, 'satis_duyuru');
  end if;
  return jsonb_build_object('durum', 'eklendi');
end $$;
revoke execute on function public.sale_cheer(bigint, text, text) from public, anon;
grant execute on function public.sale_cheer(bigint, text, text) to authenticated;
