-- Günlük prim: Pazar mesai günü değil; Pazar günü yapılan satışlar günlük prim hesabında Pazartesi gününe eklenir.
-- Aylık ciro ve aylık prim gerçek satış tarihine göre kalır.
create or replace view public.v_commission_daily with (security_invoker = true) as
 with d as (
   select s.company_id, s.seller_id,
          case when extract(isodow from s.order_date) = 7 then s.order_date + 1 else s.order_date end as day,
          count(*) as sale_count,
          sum(s.amount - coalesce(s.iyzico_refunded, 0)) as total
     from sales s
    where s.is_active and s.seller_id is not null
    group by 1, 2, 3
 )
 select d.company_id, d.seller_id, d.day, d.sale_count, d.total,
        coalesce(r.value, 0::numeric) as commission, r.min_amount as tier_min
   from d
   left join lateral (
     select cr.value, cr.min_amount from commission_rules cr
      where cr.company_id = d.company_id and cr.period = 'daily' and cr.is_active and cr.min_amount <= d.total
      order by cr.min_amount desc limit 1) r on true;

create or replace view public.v_commission_monthly with (security_invoker = true) as
 with base as (
   select s.company_id, s.seller_id, date_trunc('month', s.order_date::timestamptz)::date as month,
          count(*) as sale_count, sum(s.amount - coalesce(s.iyzico_refunded, 0)) as total
     from sales s
    where s.is_active and s.seller_id is not null
    group by 1, 2, 3
 ), dly as (
   select company_id, seller_id, date_trunc('month', day::timestamptz)::date as month,
          sum(commission) as daily_commission, count(*) filter (where commission > 0) as daily_bonus_days
     from v_commission_daily group by 1, 2, 3
 ), m as (
   select coalesce(b.company_id, x.company_id) as company_id, coalesce(b.seller_id, x.seller_id) as seller_id,
          coalesce(b.month, x.month) as month, coalesce(b.sale_count, 0)::numeric as sale_count, coalesce(b.total, 0) as total,
          coalesce(x.daily_commission, 0) as daily_commission, coalesce(x.daily_bonus_days, 0) as daily_bonus_days
     from base b full join dly x on x.company_id = b.company_id and x.seller_id = b.seller_id and x.month = b.month
 )
 select m.company_id, m.seller_id, p.full_name as seller_name, p.is_active as seller_active, m.month,
        m.sale_count, m.total, m.daily_commission, m.daily_bonus_days,
        r.kind as tier_kind, r.value as tier_value, r.min_amount as tier_min,
        coalesce(case when r.kind = 'percent' then round(m.total * r.value / 100, 2) else r.value end, 0::numeric) as monthly_commission,
        nx.min_amount as next_tier_min,
        case when nx.min_amount is not null then nx.min_amount - m.total else null::numeric end as to_next_tier
   from m
   join profiles p on p.id = m.seller_id
   left join lateral (select cr.kind, cr.value, cr.min_amount from commission_rules cr
      where cr.company_id = m.company_id and cr.period = 'monthly' and cr.is_active and cr.min_amount <= m.total
      order by cr.min_amount desc limit 1) r on true
   left join lateral (select cr.min_amount from commission_rules cr
      where cr.company_id = m.company_id and cr.period = 'monthly' and cr.is_active and cr.min_amount > m.total
      order by cr.min_amount limit 1) nx on true;

-- Satışçının "bugün" hedefi: Pazartesi günü dünkü (Pazar) satışlar da sayılır
do $$ begin
  execute replace(pg_get_functiondef('public.my_prim_next'::regproc),
    'and s.order_date = (select today from d)) as today_total',
    'and (s.order_date = (select today from d) or (extract(isodow from (select today from d)) = 1 and s.order_date = (select today from d) - 1))) as today_total');
end $$;
