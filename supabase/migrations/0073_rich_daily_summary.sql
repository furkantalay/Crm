-- Sabah 08:30 özeti: telefonda açmadan okunacak çok satırlı, sıralı rapor; Excel arşivi "yeni data" sayılmaz.
do $$ begin
  execute replace(pg_get_functiondef('public.daily_summary(uuid,date)'::regprocedure),
    $a$'new_leads', (select count(*) from customers where company_id = p_company and created_at >= v_from and created_at < v_to),$a$,
    $b$'new_leads', (select count(*) from customers where company_id = p_company and created_at >= v_from and created_at < v_to
                     and coalesce(extra->>'kaynak', '') <> 'excel_arsiv'),$b$);
end $$;

drop function if exists public.send_daily_summaries();
create or replace function public.send_daily_summaries(p_offset int default 1) returns int
language plpgsql security definer set search_path = public as $$
declare c record; s jsonb; v_day date := ((now() at time zone 'Europe/Istanbul')::date - p_offset); n int := 0;
        v_rank text; v_goal numeric; v_month date; v_web int; v_websum numeric; v_body text; v_prev numeric;
        months text[] := array['Ocak','Şubat','Mart','Nisan','Mayıs','Haziran','Temmuz','Ağustos','Eylül','Ekim','Kasım','Aralık'];
        days text[] := array['Pazartesi','Salı','Çarşamba','Perşembe','Cuma','Cumartesi','Pazar'];
begin
  v_month := date_trunc('month', v_day)::date;
  for c in select id, settings from companies loop
    s := daily_summary(c.id, v_day);
    select string_agg(
             case rn when 1 then '🥇 ' when 2 then '🥈 ' when 3 then '🥉 ' else '▫️ ' end
             || initcap(split_part(name, ' ', 1)) || ' ' || cnt || ' satış · ' || to_char(sm, 'FM999G999G990') || ' ₺', E'\n' order by rn)
      into v_rank
      from (select e->>'name' name, (e->>'sales_count')::int cnt, (e->>'sales_sum')::numeric sm,
                   row_number() over (order by (e->>'sales_sum')::numeric desc) rn
              from jsonb_array_elements(s->'sellers') e where (e->>'sales_count')::int > 0) t;
    select count(*), coalesce(sum(sa.amount), 0) into v_web, v_websum from sales sa join profiles p on p.id = sa.seller_id
     where sa.company_id = c.id and sa.is_active and sa.order_date = v_day and upper(p.full_name) = 'WEB';
    select coalesce(sum(amount), 0) into v_prev from sales where company_id = c.id and is_active and order_date = v_day - 7;
    v_goal := coalesce(nullif(c.settings->'team_goals'->>to_char(v_month, 'YYYY-MM'), ''), nullif(c.settings->>'monthly_target', ''))::numeric;
    v_body := concat_ws(E'\n',
      '💰 Ciro: ' || to_char((s->>'sales_sum')::numeric, 'FM999G999G990') || ' ₺ · ' || (s->>'sales_count') || ' satış'
        || case when v_prev > 0 then ' (geçen ' || days[extract(isodow from v_day)::int] || ' ' || to_char(v_prev, 'FM999G999G990') || ' ₺)' else '' end,
      '📅 ' || months[extract(month from v_day)::int] || ' toplamı: ' || to_char((s->>'month_sum')::numeric, 'FM999G999G990') || ' ₺'
        || case when v_goal > 0 then ' · hedef %' || round((s->>'month_sum')::numeric * 100 / v_goal) else '' end,
      coalesce(v_rank, case when p_offset = 0 then '😶 Bugün henüz satış yok' else '😶 Dün satış yok' end),
      case when v_web > 0 then '🌐 Web sitesi: ' || v_web || ' satış · ' || to_char(v_websum, 'FM999G999G990') || ' ₺' end,
      '🆕 ' || (s->>'new_leads') || ' yeni data'
        || case when (s->>'not_called')::int > 0 then ' · ⚠️ ' || (s->>'not_called') || ' aranmadı' else ' · hepsi arandı ✅' end
        || case when (s->>'links_paid')::int > 0 then ' · 🔗 ' || (s->>'links_paid') || ' link ödemesi' else '' end);
    insert into notifications (company_id, user_id, title, body, link, kind)
    select c.id, p.id, case when p_offset = 0 then '🌆 Bugünün özeti (' || to_char(v_day, 'DD.MM') || ')' else '☀️ ' || to_char(v_day, 'DD.MM') || ' ' || days[extract(isodow from v_day)::int] || ' özeti' end,
           replace(v_body, ',', '.'), '/ozet?gun=' || v_day, 'rapor'
      from profiles p where p.company_id = c.id and p.is_active and p.role in ('admin', 'yonetici');
    n := n + 1;
  end loop;
  return n;
end $$;

-- Akşam 17:30 (Pzt–Cmt) günün cirosu da aynı biçimde
select cron.schedule('evening-ciro', '30 14 * * 1-6', 'select public.send_daily_summaries(0)');

-- Gün özeti her gece 00:01 (İstanbul) = 21:01 UTC
select cron.alter_job(jobid, schedule := '1 21 * * *') from cron.job where jobname = 'daily-summary';
