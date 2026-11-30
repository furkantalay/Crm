-- Analist (hayalet yönetici): her şeyi okur, hiçbir şeyi değiştiremez; yalnızca admin onu görür.
-- (enum değeri 'analist' ayrı bir adımda eklendi: alter type user_role add value 'analist')

create or replace function is_analyst() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(current_user_role() = 'analist', false)
$$;

-- Okuma politikaları (yalnız SELECT; yazma politikalarına analist eklenmez)
do $$
declare t text;
begin
  foreach t in array array['customers','sales','satisfaction_calls','tasks','upsell_offers','daily_reports','ad_spend_daily',
                           'call_logs','expected_sales','meetings','funnel_rows','iyzico_transactions','payment_links',
                           'presence_pings','audit_logs','call_devices'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop policy if exists analist_read on %I', t);
      execute format('create policy analist_read on %I for select to authenticated using (company_id = (select current_company_id()) and (select is_analyst()))', t);
    end if;
  end loop;
end $$;

-- Reklam yönetimi: analist özel (admin'e özel) müşterileri görmez
drop policy if exists analist_read on ad_clients;
create policy analist_read on ad_clients for select to authenticated
  using (company_id = (select current_company_id()) and (select is_analyst()) and not is_admin_private);

-- Gizlilik: analist profilini yalnız admin ve kendisi görür
drop policy if exists profiles_read on profiles;
create policy profiles_read on profiles for select to authenticated using (
  company_id = (select current_company_id())
  and (role <> 'analist' or id = (select auth.uid()) or (select current_user_role()) = 'admin'));

-- Çevrim içi göstergesi: analistin izleri yalnız admin'e görünür
drop policy if exists presence_read on presence_pings;
create policy presence_read on presence_pings for select to authenticated using (
  company_id = (select current_company_id())
  and (select current_user_role()) in ('admin','yonetici')
  and ((select current_user_role()) = 'admin'
       or not exists (select 1 from profiles p where p.id = presence_pings.user_id and p.role = 'analist')));

-- Yönetici analist rolünü atayamaz / analist hesabını değiştiremez
drop policy if exists profiles_write on profiles;
create policy profiles_write on profiles for all to authenticated
  using (company_id = (select current_company_id()) and ((select current_user_role()) = 'admin'
         or ((select current_user_role()) = 'yonetici' and role not in ('admin','analist'))))
  with check (company_id = (select current_company_id()) and ((select current_user_role()) = 'admin'
         or ((select current_user_role()) = 'yonetici' and role not in ('admin','analist'))));

-- Okuma amaçlı fonksiyonlara analist eklenir (dağıtım ve işlem fonksiyonlarına eklenmez)
do $$
declare f text;
begin
  foreach f in array array['havuz_list(text,text,uuid,date,date,text,text,integer,integer)','havuz_summary()'] loop
    execute replace(pg_get_functiondef(f::regprocedure), 'in (''admin'',''yonetici'',''dataci'')', 'in (''admin'',''yonetici'',''dataci'',''analist'')');
  end loop;
  foreach f in array array['upsell_list(text)','upsell_stats(integer)','satisfaction_report_me(date)'] loop
    execute replace(pg_get_functiondef(f::regprocedure), 'in (''admin'',''yonetici'')', 'in (''admin'',''yonetici'',''analist'')');
  end loop;
end $$;

-- Rapor fonksiyonları analiste açılır; analist ekip ekranlarında ve çevrim içi izlerinde görünmez
do $$ declare f text; begin
  foreach f in array array['call_report(date,date)','funnel_report(date,date)','funnel_stages(date,date)','speed_stats(date,date)','team_activity(date)'] loop
    execute replace(pg_get_functiondef(f::regprocedure), 'current_user_role() not in (''admin'',''yonetici'')', 'current_user_role() not in (''admin'',''yonetici'',''analist'')');
  end loop;
  execute replace(pg_get_functiondef('team_activity(date)'::regprocedure), 'p.is_active and p.role <> ''admin''', 'p.is_active and p.role not in (''admin'',''analist'')');
  execute replace(pg_get_functiondef('touch_presence(boolean,boolean,text)'::regprocedure),
    'if v_company is null then return; end if;',
    'if v_company is null then return; end if;
  if current_user_role() = ''analist'' then return; end if;');
end $$;

-- Mesajlar: analist yalnız admin ile birebir yazışır; admin dışındakiler analiste yazamaz; gruplara eklenemez
do $$ begin
  execute replace(pg_get_functiondef('chat_dm(uuid)'::regprocedure), 'v_key := least(',
    'if (current_user_role() = ''analist'' and not exists (select 1 from profiles where id = p_other and role = ''admin''))
     or (current_user_role() <> ''admin'' and exists (select 1 from profiles where id = p_other and role = ''analist'')) then
    raise exception ''Kullanıcı bulunamadı'';
  end if;
  v_key := least(');
  execute replace(pg_get_functiondef('chat_group(text,uuid[],text)'::regprocedure),
    'where p.company_id = v_company and p.is_active and (p.id = any (p_members)',
    'where p.company_id = v_company and p.is_active and p.role <> ''analist'' and (p.id = any (p_members)');
end $$;

-- Analistle yazışma yalnız iki kişilik: admin denetim görünümü bu odaları açamaz, analist hiçbir gruba eklenemez
do $$ begin
  execute replace(pg_get_functiondef('chat_set_member(bigint,uuid,boolean)'::regprocedure), 'if p_on then insert',
    'if p_on and exists (select 1 from profiles where id = p_user and role = ''analist'') then raise exception ''Kullanıcı bulunamadı''; end if;
  if p_on then insert');
  execute replace(pg_get_functiondef('chat_can_read(bigint)'::regprocedure),
    'and r.kind = ''dm'' and current_user_role() = ''admin'')',
    'and r.kind = ''dm'' and current_user_role() = ''admin''
                   and not exists (select 1 from chat_members am join profiles ap on ap.id = am.user_id
                                   where am.room_id = r.id and ap.role = ''analist''))');
end $$;
