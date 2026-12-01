-- Eski müşteri formu yeniden doldurduğunda sahibi pasif/izinliyse (ör. Zeynep) müşteri "Atanmamış (yeni gelenler)"e düşer.
create or replace function public.reapply_release_owner() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.applied_at is distinct from old.applied_at and new.applied_at > now() - interval '2 days' and new.assigned_to is not null
     and exists (select 1 from profiles p where p.id = new.assigned_to and (not p.is_active or not p.receives_leads)) then
    new.assigned_to := null;
    new.assigned_at := null;
  end if;
  return new;
end $$;
drop trigger if exists customers_reapply_release on customers;
create trigger customers_reapply_release before update of applied_at on customers for each row execute function reapply_release_owner();
