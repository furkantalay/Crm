-- Memnuniyet listesi: müşteri bilgisine "aldığı eğitim" eklendi
-- (son satıştaki ürünler; yoksa eski CRM'den gelen interest_training).
drop function if exists public.satisfaction_customer_info(bigint[]);
create function public.satisfaction_customer_info(p_ids bigint[])
returns table (id bigint, full_name text, phone text, sector text, training text)
language sql stable security definer set search_path = public as $$
  select c.id, c.full_name, c.phone, c.sector,
         coalesce(
           (select string_agg(pr.name, ' + ' order by pr.sort_order)
              from sale_products sp join products pr on pr.id = sp.product_id
             where sp.sale_id = (select s.id from sales s where s.customer_id = c.id and s.is_active
                                  and exists (select 1 from sale_products x where x.sale_id = s.id)
                                  order by s.order_date desc, s.id desc limit 1)),
           nullif(c.extra->>'interest_training', '')) as training
  from customers c
  where c.id = any(p_ids) and c.company_id = current_company_id()
    and (current_user_role() <> 'satisci'
         or exists (select 1 from satisfaction_calls s where s.customer_id = c.id and s.responsible_id = auth.uid()));
$$;
revoke all on function public.satisfaction_customer_info(bigint[]) from public;
grant execute on function public.satisfaction_customer_info(bigint[]) to authenticated;
