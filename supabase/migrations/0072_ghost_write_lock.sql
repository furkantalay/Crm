-- Hayalet yönetici (rol: analist) CRM'de yalnız Furkan'a (admin) yazabilir; başka kimseye mesaj, not, görev, tebrik gönderemez.
create or replace function public.chat_can_write(p_room bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from chat_members m join chat_rooms r on r.id = m.room_id
                  where m.room_id = p_room and m.user_id = auth.uid()
                    and (r.kind <> 'announce' or current_user_role() in ('admin','yonetici'))
                    and (current_user_role() <> 'analist'
                         or (r.kind = 'dm' and not exists (select 1 from chat_members o join profiles p on p.id = o.user_id
                                                            where o.room_id = r.id and o.user_id <> auth.uid() and p.role <> 'admin'))))
$$;

create or replace function public.chat_join_announce() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.is_active and new.role <> 'analist' then
    insert into chat_members (room_id, user_id)
    select r.id, new.id from chat_rooms r where r.company_id = new.company_id and r.kind = 'announce'
    on conflict do nothing;
  end if;
  return new;
end $$;
delete from chat_members m using profiles p, chat_rooms r
 where p.id = m.user_id and p.role = 'analist' and r.id = m.room_id and r.kind <> 'dm';

drop policy if exists interactions_insert on interactions;
create policy interactions_insert on interactions for insert to authenticated
  with check (company_id = (select current_company_id()) and user_id = (select auth.uid())
              and (select current_user_role()) <> 'analist'
              and exists (select 1 from customers c where c.id = interactions.customer_id));

drop policy if exists tasks_insert on tasks;
create policy tasks_insert on tasks for insert to authenticated
  with check (company_id = (select current_company_id()) and created_by = (select auth.uid())
              and ((select current_user_role()) <> 'analist'
                   or assignee = (select auth.uid())
                   or exists (select 1 from profiles a where a.id = tasks.assignee and a.role = 'admin')));

do $$ begin
  execute replace(pg_get_functiondef('public.sale_cheer(bigint,text,text)'::regprocedure),
    'if not found then raise exception ''BULUNAMADI''; end if;',
    'if not found then raise exception ''BULUNAMADI''; end if;
  if current_user_role() = ''analist'' then raise exception ''YETKI''; end if;');
end $$;
