-- 🚨 Form akışı alarmı: tablo bağlantısı durursa ya da formlar gelmezse yönetime sesli, kapanmayan alarm; çözülene kadar 30 dk'da bir tekrar.
create table if not exists public.system_heartbeats (
  company_id uuid not null references companies(id) on delete cascade,
  name text not null, at timestamptz not null default now(),
  primary key (company_id, name)
);
alter table system_heartbeats enable row level security;

create table if not exists public.system_alarms (
  company_id uuid not null references companies(id) on delete cascade,
  name text not null, since timestamptz not null default now(), last_sent timestamptz, sent_count int not null default 0,
  primary key (company_id, name)
);
alter table system_alarms enable row level security;

-- Tablodaki Apps Script her gönderimde "nabız" bırakır
do $$ begin
  execute replace(pg_get_functiondef('public.funnel_ingest(uuid,jsonb,text)'::regprocedure),
    E'begin\n  select coalesce((settings->>''funnel_auto_create'')::boolean, false) into v_auto from companies where id = p_company;',
    E'begin\n  if p_source = ''canli'' then\n    insert into system_heartbeats (company_id, name, at) values (p_company, ''funnel_sheet'', now())\n    on conflict (company_id, name) do update set at = now();\n  end if;\n  select coalesce((settings->>''funnel_auto_create'')::boolean, false) into v_auto from companies where id = p_company;');
end $$;

create or replace function public.lead_flow_alarm_send(p_company uuid, p_name text, p_title text, p_body text) returns void
language plpgsql security definer set search_path = public as $$
declare a record;
begin
  select * into a from system_alarms where company_id = p_company and name = p_name;
  if not found then
    insert into system_alarms (company_id, name) values (p_company, p_name) returning * into a;
  end if;
  if a.last_sent is not null and a.last_sent > now() - interval '30 minutes' then return; end if;
  update system_alarms set last_sent = now(), sent_count = sent_count + 1 where company_id = p_company and name = p_name;
  insert into notifications (company_id, user_id, title, body, link, kind, sticky)
  select p_company, p.id,
         case when a.sent_count > 0 then '🚨🚨 HÂLÂ ÇÖZÜLMEDİ (' || (a.sent_count + 1) || '. uyarı): ' else '🚨 ACİL: ' end || p_title,
         p_body || ' · Sorun ' || floor(extract(epoch from now() - a.since) / 60)::int || ' dakikadır sürüyor.', '/havuz?kaynak=atanmamis', 'gorev', true
    from profiles p where p.company_id = p_company and p.is_active and p.role in ('admin', 'yonetici', 'analist');
end $$;

create or replace function public.lead_flow_alarm_clear(p_company uuid, p_name text, p_msg text) returns void
language plpgsql security definer set search_path = public as $$
declare a record;
begin
  delete from system_alarms where company_id = p_company and name = p_name returning * into a;
  if a.sent_count > 0 then
    insert into notifications (company_id, user_id, title, body, link, kind)
    select p_company, p.id, '✅ Düzeldi: ' || p_msg, 'Alarm ' || floor(extract(epoch from now() - a.since) / 60)::int || ' dakika sürdü.', '/havuz?kaynak=atanmamis', 'genel'
      from profiles p where p.company_id = p_company and p.is_active and p.role in ('admin', 'yonetici', 'analist');
  end if;
end $$;

create or replace function public.lead_flow_check() returns void language plpgsql security definer set search_path = public as $$
declare c record; v_ping timestamptz; v_last timestamptz; v_now timestamp := now() at time zone 'Europe/Istanbul'; v_h int;
        v_today_start timestamptz;
begin
  v_h := extract(hour from v_now);
  v_today_start := date_trunc('day', v_now) at time zone 'Europe/Istanbul';
  for c in select id from companies loop
    -- 1) Tablo bağlantısı (Apps Script) 20 dk'dır hiç gönderim yapmıyor: her saat kontrol
    select at into v_ping from system_heartbeats where company_id = c.id and name = 'funnel_sheet';
    if v_ping is not null and v_ping < now() - interval '20 minutes' then
      perform lead_flow_alarm_send(c.id, 'sheet_down', 'Form tablosu CRM''e bağlanmıyor!',
        'YENİ FUNNEL RANDEVULAR tablosundan ' || floor(extract(epoch from now() - v_ping) / 60)::int || ' dk''dır veri gelmiyor. Tablonun betiği (Apps Script) durmuş olabilir.');
    elsif v_ping is not null then
      perform lead_flow_alarm_clear(c.id, 'sheet_down', 'Form tablosu bağlantısı tekrar çalışıyor');
    end if;

    -- 2) Formlar düşmüyor (09:00–22:00)
    select max(first_seen_at) into v_last from funnel_rows where company_id = c.id and source = 'canli' and sheet = 'TÜM DATA';
    if v_h between 9 and 21 and v_last is not null and (
         (v_h < 11 and v_last < v_today_start)                       -- sabah: gece yarısından beri hiç form yok
      or (v_h >= 11 and v_last < now() - interval '2 hours')) then  -- gün içi: 2 saattir form yok
      perform lead_flow_alarm_send(c.id, 'no_leads', 'Reklam formları CRM''e düşmüyor!',
        'Son form ' || to_char(v_last at time zone 'Europe/Istanbul', 'DD.MM HH24:MI') || '''de geldi. sistemler.io → Otomasyon → Eğitim Başvuru → Execution logs''ta "Create Spreadsheet Row" hatasına ve Google bağlantısına bakın; reklamlar durmuş da olabilir');
    elsif v_last is not null and v_last >= now() - interval '2 hours' then
      perform lead_flow_alarm_clear(c.id, 'no_leads', 'Formlar tekrar CRM''e düşüyor');
    end if;
  end loop;
end $$;
revoke execute on function public.lead_flow_check(), public.lead_flow_alarm_send(uuid, text, text, text), public.lead_flow_alarm_clear(uuid, text, text) from public, anon, authenticated;
select cron.schedule('lead-flow-check', '*/10 * * * *', 'select public.lead_flow_check()');
