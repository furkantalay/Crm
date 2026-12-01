-- 1) Aynı numaranın diğer kayıtlarındaki notlar müşteri kartında görünür (eski CRM her başvuruda yeni kayıt açmış).
-- 2) Satışçılar birbirine birebir mesaj atamaz; yönetim/datacı ile yazışabilir.
-- (Canlıda uygulanan tanımlar: customer_related_history(bigint), chat_dm(uuid) satışçı↔satışçı engeli,
--  chat_can_write(bigint) satışçı↔satışçı dm yazma engeli.)
create or replace function public.customer_related_history(p_customer bigint)
returns table (customer_id bigint, owner_name text, owner_active boolean, created_at timestamptz, author text, channel text, note text)
language sql stable security definer set search_path = public as $$
  with me as (
    select c.id, c.company_id, c.phone_norm from customers c
     where c.id = p_customer and c.company_id = current_company_id()
       and (is_staff() or c.assigned_to = auth.uid() or is_analyst())
  )
  select o.id, op.full_name, coalesce(op.is_active, false), i.created_at, u.full_name, i.channel, i.note
    from me join customers o on o.company_id = me.company_id and o.phone_norm = me.phone_norm and o.id <> me.id
    join interactions i on i.customer_id = o.id
    left join profiles op on op.id = o.assigned_to
    left join profiles u on u.id = i.user_id
   where me.phone_norm is not null and coalesce(i.note, '') <> ''
   order by i.created_at desc
   limit 200;
$$;
revoke execute on function public.customer_related_history(bigint) from public, anon;
grant execute on function public.customer_related_history(bigint) to authenticated;
