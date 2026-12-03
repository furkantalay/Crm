-- =====================================================================
-- SOHBETTE GÖRSEL GÖNDERME
--  * chat_messages.image_path: 'chat' kovasındaki dosya yolu (<şirket>/<oda>/<dosya>)
--  * Görselli mesajda yazı boş olabilir (görsel + isteğe bağlı açıklama)
--  * Kova gizli: dosyayı yalnız odayı okuyabilen görür, yalnız odaya yazabilen yükler
-- =====================================================================

alter table chat_messages add column if not exists image_path text;

alter table chat_messages drop constraint if exists chat_messages_body_check;
alter table chat_messages add constraint chat_messages_body_check
  check (length(body) <= 4000 and (length(body) >= 1 or image_path is not null));

-- Görsel yolu mesajın kendi şirketine ve odasına ait olmalı
drop policy if exists chat_messages_insert on chat_messages;
create policy chat_messages_insert on chat_messages for insert
  with check (company_id = (select current_company_id()) and user_id = (select auth.uid()) and chat_can_write(room_id)
              and (image_path is null
                   or (split_part(image_path, '/', 1) = company_id::text and split_part(image_path, '/', 2) = room_id::text)));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('chat', 'chat', false, 10485760, array['image/jpeg','image/png','image/webp','image/gif'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists chat_obj_insert on storage.objects;
create policy chat_obj_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'chat'
  and (storage.foldername(name))[1] = (select public.current_company_id())::text
  and (storage.foldername(name))[2] ~ '^[0-9]+$'
  and public.chat_can_write(((storage.foldername(name))[2])::bigint));

drop policy if exists chat_obj_read on storage.objects;
create policy chat_obj_read on storage.objects for select to authenticated using (
  bucket_id = 'chat'
  and (storage.foldername(name))[1] = (select public.current_company_id())::text
  and (storage.foldername(name))[2] ~ '^[0-9]+$'
  and public.chat_can_read(((storage.foldername(name))[2])::bigint));

-- Oda listesindeki son mesaj önizlemesi: görselse "📷"
create or replace function chat_my_rooms()
returns table (room_id bigint, kind text, title text, other_id uuid, last_message_at timestamptz,
               last_body text, last_user text, unread int, member_count int)
language sql stable security definer set search_path = public as $$
  select r.id, r.kind,
         case when r.kind = 'dm' then (select p.full_name from chat_members m2 join profiles p on p.id = m2.user_id
                                         where m2.room_id = r.id and m2.user_id <> auth.uid() limit 1)
              else r.name end,
         case when r.kind = 'dm' then (select m2.user_id from chat_members m2 where m2.room_id = r.id and m2.user_id <> auth.uid() limit 1) end,
         r.last_message_at,
         (select case when x.image_path is not null then '📷 ' || coalesce(nullif(left(x.body, 76), ''), 'Görsel')
                      else left(x.body, 80) end
            from chat_messages x where x.room_id = r.id order by x.created_at desc limit 1),
         (select p.full_name from chat_messages x join profiles p on p.id = x.user_id where x.room_id = r.id order by x.created_at desc limit 1),
         (select count(*)::int from chat_messages x where x.room_id = r.id and x.created_at > m.last_read_at and x.user_id <> auth.uid()),
         (select count(*)::int from chat_members m3 where m3.room_id = r.id)
    from chat_members m join chat_rooms r on r.id = m.room_id
   where m.user_id = auth.uid()
   order by coalesce(r.last_message_at, r.created_at) desc
$$;
