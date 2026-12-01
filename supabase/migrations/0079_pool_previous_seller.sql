-- Atanmamış datalarda "daha önce kim görüştü" görünsün; tek tıkla o satışçıya geri verilebilsin.
-- Önceki satışçı: aynı numaralı başka kayıtın sahibi > müşteriye son not yazan satışçı.
create or replace function public.customer_prev_seller(p_customer bigint) returns uuid
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select o.assigned_to from customers c join customers o on o.company_id = c.company_id and o.phone_norm = c.phone_norm and o.id <> c.id
       join profiles p on p.id = o.assigned_to where c.id = p_customer and p.role = 'satisci' order by p.is_active desc, o.last_action_at desc nulls last limit 1),
    (select i.user_id from interactions i join profiles p on p.id = i.user_id
      where i.customer_id = p_customer and p.role = 'satisci' order by i.created_at desc limit 1));
$$;

do $$ begin
  execute replace(pg_get_functiondef('public.havuz_list(text,text,uuid,date,date,text,text,integer,integer)'::regprocedure),
    $a$           case when b.assigned_to is not null then b.owner_name
                when b.extra->>'excel_agent' is not null then 'Excel: ' || (b.extra->>'excel_agent') end prev$a$,
    $b$           case when b.assigned_to is not null then b.owner_name
                when b.extra->>'excel_agent' is not null then 'Excel: ' || (b.extra->>'excel_agent')
                else (select '👤 Daha önce: ' || pp.full_name from profiles pp where pp.id = customer_prev_seller(b.id)) end prev$b$);
end $$;

-- Seçilenleri daha önce görüşen (aktif) satışçıya ver
create or replace function public.havuz_return_prev(p_ids bigint[]) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r record; v_prev uuid; n int := 0; skip int := 0; v_me text;
begin
  if current_user_role() not in ('admin', 'yonetici', 'dataci') then raise exception 'Yetkiniz yok'; end if;
  select full_name into v_me from profiles where id = auth.uid();
  for r in select c.id, c.company_id from customers c where c.id = any (p_ids) and c.company_id = current_company_id() and c.is_active
                and (c.assigned_to is null or not exists (select 1 from profiles p where p.id = c.assigned_to and p.is_active)) loop
    v_prev := customer_prev_seller(r.id);
    if v_prev is null or not exists (select 1 from profiles p where p.id = v_prev and p.is_active and p.receives_leads) then
      skip := skip + 1; continue;
    end if;
    update customers set assigned_to = v_prev, assigned_at = now(), assigned_by = auth.uid(), speed_alert = 2 where id = r.id;
    insert into interactions (company_id, customer_id, user_id, channel, note)
    values (r.company_id, r.id, auth.uid(), 'Not', 'Daha önce görüştüğü için ' || (select full_name from profiles where id = v_prev) || '''a geri verildi (' || coalesce(v_me, '-') || ').');
    n := n + 1;
  end loop;
  return jsonb_build_object('atanan', n, 'atlanan', skip);
end $$;
revoke execute on function public.havuz_return_prev(bigint[]) from public, anon;
grant execute on function public.havuz_return_prev(bigint[]) to authenticated;

-- Eski CRM'den gelen mükerrer kayıtlar: sahibi olan kopya kalır, atanmamış kopya pasife alınır
update customers u set is_active = false, deactivated_at = now(),
  extra = coalesce(u.extra, '{}'::jsonb) || jsonb_build_object('mukerrer_of', o.id)
from customers o
where u.company_id = o.company_id and u.phone_norm = o.phone_norm and u.id <> o.id
  and u.is_active and u.assigned_to is null and o.assigned_to is not null and o.is_active
  and not exists (select 1 from sales s where s.customer_id = u.id)
  and not exists (select 1 from interactions i where i.customer_id = u.id);
