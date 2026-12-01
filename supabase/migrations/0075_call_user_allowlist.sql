-- Yalnız izin verilen kullanıcıların aramaları kaydedilir (settings.call_users). Liste boşsa kimseninki kaydedilmez.
update companies set settings = coalesce(settings, '{}'::jsonb) || jsonb_build_object('call_users', '[]'::jsonb);

create or replace function public.call_logs_cutoff() returns trigger language plpgsql security definer set search_path = public as $$
declare v_since timestamptz; v_users jsonb;
begin
  select (settings->>'calls_since')::timestamptz, settings->'call_users' into v_since, v_users from companies where id = new.company_id;
  if v_since is not null and new.started_at < v_since then return null; end if;
  if v_users is not null and not (v_users ? new.user_id::text) then return null; end if;
  return new;
end $$;

-- Selen'in kişisel telefonu ve Zeynep'in cihaz kaydı kaldırıldı
delete from call_devices where user_id in ('0ad48856-5414-41c0-8511-bed1cf97b387', '4e03b2b6-c21b-43e6-b5d7-4ac11511a1d7');
