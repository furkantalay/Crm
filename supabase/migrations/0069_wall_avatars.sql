-- Satış duvarı: avatar, renk, satışa ait rozetler; profil fotoğrafı deposu
drop function if exists public.sales_wall(int);
create function public.sales_wall(p_days int default 7)
returns table (sale_id bigint, seller_id uuid, seller_name text, avatar_url text, color text, products text, sold_at timestamptz, order_date date,
               cheers jsonb, messages jsonb, my_emojis text[], badges text[])
language sql stable security definer set search_path = public as $$
  select s.id, s.seller_id, p.full_name, p.avatar_url, p.color,
         coalesce((select string_agg(pr.name, ', ') from sale_products sp join products pr on pr.id = sp.product_id where sp.sale_id = s.id),
                  nullif(s.extra->>'training_name', '')),
         s.created_at, s.order_date,
         coalesce((select jsonb_object_agg(e, n) from (select emoji e, count(*) n from sale_cheers c where c.sale_id = s.id and c.message is null group by emoji) x), '{}'::jsonb),
         coalesce((select jsonb_agg(jsonb_build_object('who', u.full_name, 'text', c.message, 'at', c.created_at) order by c.created_at)
                     from sale_cheers c join profiles u on u.id = c.user_id where c.sale_id = s.id and c.message is not null), '[]'::jsonb),
         coalesce((select array_agg(c.emoji) from sale_cheers c where c.sale_id = s.id and c.user_id = auth.uid() and c.message is null), '{}'),
         coalesce((select array_agg(b.badge || coalesce(':' || b.note, '')) from seller_badges b where b.sale_id = s.id), '{}')
    from sales s join profiles p on p.id = s.seller_id
   where s.company_id = (select current_company_id()) and s.is_active
     and p.role = 'satisci' and upper(p.full_name) <> 'WEB'
     and s.order_date >= (now() at time zone 'Europe/Istanbul')::date - greatest(1, least(p_days, 60))
   order by s.created_at desc
   limit 200;
$$;
revoke execute on function public.sales_wall(int) from public, anon;
grant execute on function public.sales_wall(int) to authenticated;

-- Kişi kendi profil fotoğrafını ve rengini değiştirir
create or replace function public.set_my_look(p_avatar text default null, p_color text default null, p_clear boolean default false)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_color is not null and p_color !~ '^#[0-9a-fA-F]{6}$' then raise exception 'RENK'; end if;
  update profiles set
    avatar_url = case when p_clear then null when p_avatar is not null then p_avatar else avatar_url end,
    color = coalesce(p_color, color)
  where id = auth.uid();
end $$;
revoke execute on function public.set_my_look(text, text, boolean) from public, anon;
grant execute on function public.set_my_look(text, text, boolean) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 3145728, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists avatars_own_write on storage.objects;
create policy avatars_own_write on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists avatars_own_update on storage.objects;
create policy avatars_own_update on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists avatars_own_delete on storage.objects;
create policy avatars_own_delete on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
