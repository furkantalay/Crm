-- Memnuniyet listesinde satışçı, kendisine verilen memnuniyet aramasının müşteri adını/telefonunu görebilsin
-- (müşteri başka satışçıya atanmış olsa bile; müşteri kaydının tamamı açılmaz).
create or replace function public.satisfaction_customer_info(p_ids bigint[])
returns table (id bigint, full_name text, phone text, sector text)
language sql stable security definer set search_path = public as $$
  select c.id, c.full_name, c.phone, c.sector
  from customers c
  where c.id = any(p_ids) and c.company_id = current_company_id()
    and (current_user_role() <> 'satisci'
         or exists (select 1 from satisfaction_calls s where s.customer_id = c.id and s.responsible_id = auth.uid()));
$$;
revoke all on function public.satisfaction_customer_info(bigint[]) from public;
grant execute on function public.satisfaction_customer_info(bigint[]) to authenticated;
