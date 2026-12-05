-- 0123: Analist (Fhurkan) Furkan'a ekipten birine düşen bir iş yazınca ghost-relay edge fonksiyonu
-- Furkan adına o kişiye DM + takip görevi (source 'analist') açar, analiste "hallediyorum" cevabı yazar.
-- Kapatmak için: update companies set settings = settings || '{"analist_relay":"off"}' where slug='dijitalbiradam';
create or replace function public.analist_relay_trigger() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
begin
  if new.body is null or length(trim(new.body)) = 0 then return new; end if;
  if not exists (select 1 from profiles where id = new.user_id and role = 'analist') then return new; end if;
  if not exists (select 1 from chat_rooms where id = new.room_id and kind = 'dm') then return new; end if;
  perform net.http_post(
    url := 'https://unlcqrfaawhqzkgwzdbu.supabase.co/functions/v1/ghost-relay?token=' || (select token from sync_control where name = 'ghost'),
    body := jsonb_build_object('id', new.id),
    headers := '{"content-type":"application/json"}'::jsonb,
    timeout_milliseconds := 60000);
  return new;
exception when others then
  return new;
end $$;

drop trigger if exists trg_analist_relay on public.chat_messages;
create trigger trg_analist_relay after insert on public.chat_messages
  for each row execute function public.analist_relay_trigger();
