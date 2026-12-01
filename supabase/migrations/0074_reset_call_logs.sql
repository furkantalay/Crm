-- Çağrı geçmişi sıfırlandı (1 Aralık 2026); bu tarihten önceki aramalar bir daha kaydedilmez.
delete from call_logs;
update companies set settings = coalesce(settings, '{}'::jsonb) || jsonb_build_object('calls_since', '2026-12-01T00:00:00+03:00');

create or replace function public.call_logs_cutoff() returns trigger language plpgsql security definer set search_path = public as $$
declare v_since timestamptz;
begin
  select (settings->>'calls_since')::timestamptz into v_since from companies where id = new.company_id;
  if v_since is not null and new.started_at < v_since then return null; end if;
  return new;
end $$;
drop trigger if exists call_logs_cutoff on call_logs;
create trigger call_logs_cutoff before insert on call_logs for each row execute function call_logs_cutoff();
