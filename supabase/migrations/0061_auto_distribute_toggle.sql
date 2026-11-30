-- Otomatik data dağıtımı anahtarı: settings.auto_distribute = false ise yeni datalar sahipsiz (havuzda) bekler.
create or replace function public.pick_lead_owner(p_company uuid)
 returns uuid language sql security definer set search_path to 'public' as $function$
  with s as (select * from lead_distribution_state(p_company) where receives_leads),
  pool as (select * from s where online or not exists (select 1 from s where online))
  select user_id from pool
   where coalesce((select (settings->>'auto_distribute')::boolean from companies where id = p_company), true)
   order by (today_count + 1) / weight, random() limit 1
$function$;
-- 30 Kasım: geçişte dağıtım kapalı (Furkan Bey): yeni datalar havuzda bekler, günlük havuz dağıtımı 0.
update companies set settings = settings || '{"auto_distribute": false, "pool_daily": 0}'::jsonb where slug = 'dijitalbiradam';
-- 30 Kasım (elle): Selen'in iki hesabı birleştirildi (selensahin → selen), ZEYNEP doğum izninde pasif.
