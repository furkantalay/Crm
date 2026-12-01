-- İlk temas: Havuz/yönlendirme notları "dokunuldu" sayılmasın; son 30 gün geriye dönük düzeltildi.
create or replace function touch_first_from_interaction() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.user_id is not null and coalesce(new.channel, '') not in ('Excel', 'Mükerrer Data', 'Funnel', 'Havuz')
     and not is_routing_note(new.note) then
    update customers set first_touch_at = new.created_at
     where id = new.customer_id and assigned_at is not null and first_touch_at is null and new.created_at >= assigned_at;
  end if;
  return new;
end $$;
