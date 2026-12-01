-- Ana hat (SELEN hesabı) aramaları kaydedilir; SELEN SAHIN (kişisel telefon) kaydedilmez.
update companies set settings = settings || jsonb_build_object('call_users', jsonb_build_array('0ffe323f-09e1-4002-a085-4ff7a9f0bb3a'))
where id = '7d11b3ec-2a90-4714-beb6-d3fc88a7668b';

-- Cevapsız arama 10 dk içinde geri dönülmediyse Merve + Selen'e alarm
alter table call_logs add column if not exists alert_sent_at timestamptz;

create or replace function public.call_returned_at(p_company uuid, p_phone text, p_after timestamptz) returns timestamptz
language sql stable security definer set search_path = public as $$
  select min(x.started_at) from call_logs x
   where x.company_id = p_company and x.phone_norm = p_phone and x.started_at > p_after
     and (x.direction = 'out' or (x.direction = 'in' and x.duration_sec > 0));
$$;

create or replace function public.missed_call_alerts() returns int language plpgsql security definer set search_path = public as $$
declare r record; n int := 0; v_who text;
begin
  for r in
    select c.company_id, c.phone_norm, min(c.started_at) first_at, max(c.started_at) last_at, count(*) cnt,
           (array_agg(c.customer_id order by c.started_at desc) filter (where c.customer_id is not null))[1] cust,
           (array_agg(p.full_name order by c.started_at desc))[1] line_user
      from call_logs c left join profiles p on p.id = c.user_id
     where c.direction = 'missed' and c.alert_sent_at is null
       and c.started_at < now() - interval '10 minutes' and c.started_at > now() - interval '12 hours'
       and call_returned_at(c.company_id, c.phone_norm, c.started_at) is null
     group by c.company_id, c.phone_norm
  loop
    select full_name into v_who from customers where id = r.cust;
    insert into notifications (company_id, user_id, customer_id, title, body, link, kind)
    select r.company_id, pr.id, r.cust,
           '📞 Cevapsız arama ' || floor(extract(epoch from now() - r.first_at) / 60)::int || ' dk''dır dönülmedi!',
           concat_ws(' · ', coalesce(v_who, '0' || r.phone_norm || ' (CRM''de kayıtlı değil)'),
                     case when r.cnt > 1 then r.cnt || ' kez aradı' end,
                     'Hat: ' || coalesce(initcap(split_part(r.line_user, ' ', 1)), '-'),
                     'Son arama ' || to_char(r.last_at at time zone 'Europe/Istanbul', 'HH24:MI')),
           case when r.cust is not null then '/datalar/' || r.cust else '/aramalar' end, 'gorev'
      from profiles pr
     where pr.company_id = r.company_id and pr.is_active
       and (pr.role = 'yonetici' or pr.id in ('0ad48856-5414-41c0-8511-bed1cf97b387', '0ffe323f-09e1-4002-a085-4ff7a9f0bb3a'));
    update call_logs set alert_sent_at = now()
     where company_id = r.company_id and phone_norm = r.phone_norm and direction = 'missed' and alert_sent_at is null and started_at <= r.last_at;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.missed_call_alerts() from public, anon, authenticated;
select cron.schedule('missed-call-alerts', '*/2 * * * *', 'select public.missed_call_alerts()');

-- Rapor: cevapsız aramalara dönüş hızı (gün bazında)
create or replace function public.missed_call_stats(p_company uuid, p_from date, p_to date) returns jsonb
language sql stable security definer set search_path = public as $$
  with m as (
    select c.user_id, c.phone_norm, c.started_at,
           call_returned_at(c.company_id, c.phone_norm, c.started_at) ret
      from call_logs c
     where c.company_id = coalesce((select current_company_id()), p_company) and c.direction = 'missed'
       and (c.started_at at time zone 'Europe/Istanbul')::date between p_from and p_to
  ), f as (
    select *, extract(epoch from ret - started_at) / 60 mins from m
  )
  select jsonb_build_object(
    'total', count(*),
    'fast', count(*) filter (where mins <= 10),
    'late', count(*) filter (where mins > 10),
    'never', count(*) filter (where ret is null),
    'avg_min', round(avg(mins)::numeric, 1),
    'by_line', coalesce((select jsonb_agg(x) from (
        select coalesce(p.full_name, '-') line, count(*) total, count(*) filter (where f2.mins <= 10) fast,
               count(*) filter (where f2.ret is null) never, round(avg(f2.mins)::numeric, 1) avg_min
          from f f2 left join profiles p on p.id = f2.user_id group by 1 order by 2 desc) x), '[]'::jsonb))
  from f;
$$;
grant execute on function public.missed_call_stats(uuid, date, date) to authenticated;

-- send_daily_summaries(): rapora "📞 Cevapsız arama: X · ⚡ 10 dk içinde · ⏳ geç · ❌ dönülmeyen" satırı eklendi (canlıda replace ile).
-- Selen artık SELEN (0ffe323f) hesabını kullanıyor: grup üyelikleri ve reklam ödemesi bildirimi bu hesaba taşındı.
