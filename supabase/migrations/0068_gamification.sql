-- Coşku paketi: ekip hedefi, rozetler, seri, haftalık MVP, gün sonu özeti, profil foto/renk
alter table profiles add column if not exists avatar_url text;
alter table profiles add column if not exists color text;

create table if not exists public.seller_badges (
  id bigint generated always as identity primary key,
  company_id uuid not null references companies(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  badge text not null check (badge in ('ilk_satis','seri','liste_fiyati','haftanin_yildizi')),
  ref_date date not null,
  sale_id bigint references sales(id) on delete set null,
  note text,
  created_at timestamptz not null default now()
);
create unique index if not exists seller_badges_sale on seller_badges (badge, sale_id) where sale_id is not null and badge = 'liste_fiyati';
create unique index if not exists seller_badges_day on seller_badges (company_id, badge, ref_date) where badge in ('ilk_satis','haftanin_yildizi');
create unique index if not exists seller_badges_seri on seller_badges (user_id, badge, ref_date) where badge = 'seri';
create index if not exists seller_badges_user on seller_badges (user_id, created_at desc);
alter table seller_badges enable row level security;
drop policy if exists sb_read on seller_badges;
create policy sb_read on seller_badges for select to authenticated using (company_id = (select current_company_id()));

create table if not exists public.team_goal_hits (
  company_id uuid not null references companies(id) on delete cascade,
  month date not null, pct int not null, hit_at timestamptz not null default now(),
  primary key (company_id, month, pct)
);
alter table team_goal_hits enable row level security;
drop policy if exists tgh_read on team_goal_hits;
create policy tgh_read on team_goal_hits for select to authenticated using (company_id = (select current_company_id()));

create table if not exists public.weekly_awards (
  id bigint generated always as identity primary key,
  company_id uuid not null references companies(id) on delete cascade,
  week_start date not null, category text not null, user_id uuid not null references profiles(id) on delete cascade,
  value numeric not null, created_at timestamptz not null default now(),
  unique (company_id, week_start, category)
);
alter table weekly_awards enable row level security;
drop policy if exists wa_read on weekly_awards;
create policy wa_read on weekly_awards for select to authenticated using (company_id = (select current_company_id()));

-- Aralık 2026 ekip hedefi
update companies set settings = jsonb_set(coalesce(settings, '{}'::jsonb), '{team_goals}',
  coalesce(settings->'team_goals', '{}'::jsonb) || '{"2026-12": 2500000}'::jsonb)
where id = '7d11b3ec-2a90-4714-beb6-d3fc88a7668b';

create or replace function public.is_real_seller(p uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = p and role = 'satisci' and upper(full_name) <> 'WEB');
$$;

-- Seri: art arda satış yapılan iş günü sayısı (Pzt–Cmt; Pazar satışı Pazartesi sayılır). Bugün henüz satış yoksa dünden itibaren sayar (seri bozulmamış).
create or replace function public.seller_streak(p_user uuid, p_day date default null) returns int
language plpgsql stable security definer set search_path = public as $$
declare d date := coalesce(p_day, (now() at time zone 'Europe/Istanbul')::date); n int := 0; i int := 0; has boolean;
begin
  if extract(isodow from d) = 7 then d := d + 1; end if;
  loop
    select exists (select 1 from sales where seller_id = p_user and is_active
       and (order_date = d or (extract(isodow from d) = 1 and order_date = d - 1))) into has;
    if has then n := n + 1;
    elsif i > 0 then exit;
    end if;
    i := i + 1;
    d := d - case when extract(isodow from d) = 1 then 2 else 1 end;
    exit when i > 90;
  end loop;
  return n;
end $$;

create or replace function public.notify_badge(p_company uuid, p_user uuid, p_title text, p_body text) returns void
language sql security definer set search_path = public as $$
  insert into notifications (company_id, user_id, title, body, link, kind) values (p_company, p_user, p_title, p_body, '/', 'rozet');
$$;

-- Satış sonrası: ilk satış rozeti, seri rozeti, ekip hedefi eşikleri
create or replace function public.gamify_sale() returns trigger language plpgsql security definer set search_path = public as $$
declare v_d date := (now() at time zone 'Europe/Istanbul')::date; v_first text; s int; v_goal numeric; v_total numeric;
        v_month date := date_trunc('month', (now() at time zone 'Europe/Istanbul'))::date; th int; v_msg text;
begin
  if not new.is_active or new.legacy_id is not null or new.order_date < v_d - 1 then return new; end if;
  -- ekip hedefi (tüm satışlar)
  v_goal := (select coalesce(nullif(settings->'team_goals'->>to_char(v_month, 'YYYY-MM'), ''), nullif(settings->>'monthly_target', ''))::numeric from companies where id = new.company_id);
  if v_goal > 0 then
    select coalesce(sum(amount), 0) into v_total from sales where company_id = new.company_id and is_active and order_date >= v_month;
    foreach th in array array[50, 75, 100] loop
      if v_total >= v_goal * th / 100 and not exists (select 1 from team_goal_hits where company_id = new.company_id and month = v_month and pct = th) then
        insert into team_goal_hits (company_id, month, pct) values (new.company_id, v_month, th);
        v_msg := case th when 50 then 'Yolun yarısı bitti, hep beraber devam! 💪' when 75 then 'Son düzlüğe girdik, bitiriyoruz! 🚀' else 'HEDEF TAMAM! Hepinizle gurur duyuyoruz 🏆' end;
        insert into notifications (company_id, user_id, title, body, link, kind)
        select new.company_id, p.id, '🎯 EKİP HEDEFİNİN %' || th || '''İ TAMAM!', v_msg, '/', 'ekip_hedef'
          from profiles p where p.company_id = new.company_id and p.is_active and upper(p.full_name) <> 'WEB';
      end if;
    end loop;
  end if;
  if not is_real_seller(new.seller_id) or new.order_date <> v_d then return new; end if;
  -- günün ilk satışı
  if not exists (select 1 from seller_badges where company_id = new.company_id and badge = 'ilk_satis' and ref_date = v_d)
     and not exists (select 1 from sales x where x.company_id = new.company_id and x.id <> new.id and x.is_active and x.order_date = v_d and is_real_seller(x.seller_id)) then
    insert into seller_badges (company_id, user_id, badge, ref_date, sale_id) values (new.company_id, new.seller_id, 'ilk_satis', v_d, new.id)
    on conflict do nothing;
    if found then perform notify_badge(new.company_id, new.seller_id, '☀️ Rozet: Günün ilk satışı!', 'Bugün ekipte ilk satışı sen yaptın, günü sen açtın!'); end if;
  end if;
  -- seri
  s := seller_streak(new.seller_id, v_d);
  if s >= 3 and s in (3, 5, 7, 10, 15, 20, 25) then
    insert into seller_badges (company_id, user_id, badge, ref_date, sale_id, note) values (new.company_id, new.seller_id, 'seri', v_d, new.id, s::text)
    on conflict do nothing;
    if found then perform notify_badge(new.company_id, new.seller_id, '🔥 Rozet: ' || s || ' gün üst üste satış!', 'Seri devam ediyor, sakın bozma! 🔥'); end if;
  end if;
  return new;
exception when others then return new;
end $$;
drop trigger if exists sales_gamify on sales;
create trigger sales_gamify after insert on sales for each row execute function gamify_sale();

-- Liste fiyatından satış (ürünler sale_products ile bağlanınca kontrol edilir)
create or replace function public.gamify_list_price() returns trigger language plpgsql security definer set search_path = public as $$
declare s record; v_list numeric; v_d date := (now() at time zone 'Europe/Istanbul')::date;
begin
  select * into s from sales where id = new.sale_id;
  if not found or not s.is_active or s.legacy_id is not null or s.order_date < v_d - 1 or not is_real_seller(s.seller_id) then return new; end if;
  select sum(p.list_price) into v_list from sale_products sp join products p on p.id = sp.product_id where sp.sale_id = s.id;
  if coalesce(v_list, 0) > 0 and s.amount >= v_list then
    insert into seller_badges (company_id, user_id, badge, ref_date, sale_id) values (s.company_id, s.seller_id, 'liste_fiyati', s.order_date, s.id)
    on conflict do nothing;
    if found then perform notify_badge(s.company_id, s.seller_id, '💎 Rozet: Liste fiyatından sattın!', 'İndirim yapmadan sattın, işte profesyonellik! 💎'); end if;
  end if;
  return new;
exception when others then return new;
end $$;
drop trigger if exists sale_products_gamify on sale_products;
create trigger sale_products_gamify after insert on sale_products for each row execute function gamify_list_price();

-- Haftalık ödüller (önceki Pzt–Paz); Pazartesi 10:30 duyuru
create or replace function public.weekly_awards_run(p_company uuid, p_week_start date default null) returns int
language plpgsql security definer set search_path = public as $$
declare ws date := coalesce(p_week_start, date_trunc('week', (now() at time zone 'Europe/Istanbul'))::date - 7);
        we date := ws + 6; r record; lines text[] := '{}'; n int := 0; v_cold uuid;
begin
  select id into v_cold from lookups where company_id = p_company and category = 'data_type' and label = 'Eski Data' limit 1;
  for r in
    with sel as (select id, full_name from profiles where company_id = p_company and role = 'satisci' and is_active and upper(full_name) <> 'WEB'),
    c as (
      select 'ciro' cat, '💰 En çok ciro' lbl, s.seller_id uid, sum(s.amount) val from sales s join sel on sel.id = s.seller_id
        where s.company_id = p_company and s.is_active and s.order_date between ws and we group by 3
      union all
      select 'arama', '📞 En çok arama', l.user_id, count(*) from call_logs l join sel on sel.id = l.user_id
        where l.company_id = p_company and l.direction = 'out' and (l.started_at at time zone 'Europe/Istanbul')::date between ws and we group by 3
      union all
      select 'konusma', '🗣️ En uzun konuşma', l.user_id, sum(l.duration_sec) from call_logs l join sel on sel.id = l.user_id
        where l.company_id = p_company and (l.started_at at time zone 'Europe/Istanbul')::date between ws and we group by 3
      union all
      select 'memnuniyet', '💚 En çok memnuniyet araması', coalesce(m.updated_by, m.responsible_id), count(*) from satisfaction_calls m
        join profiles p on p.id = coalesce(m.updated_by, m.responsible_id) and p.role <> 'admin'
        where m.company_id = p_company and m.status <> 'bekliyor' and m.called_at is not null
          and (m.called_at at time zone 'Europe/Istanbul')::date between ws and we group by 3
      union all
      select 'soguk', '🧊 En çok soğuk satış', s.seller_id, count(*) from sales s join sel on sel.id = s.seller_id
        left join customers cu on cu.id = s.customer_id
        where s.company_id = p_company and s.is_active and s.order_date between ws and we
          and coalesce(s.data_type_id, cu.data_type_id) = v_cold group by 3
    ),
    best as (select distinct on (cat) cat, lbl, uid, val from c where val > 0 order by cat, val desc)
    select b.*, p.full_name from best b join profiles p on p.id = b.uid
    order by array_position(array['ciro','arama','konusma','memnuniyet','soguk'], b.cat)
  loop
    insert into weekly_awards (company_id, week_start, category, user_id, value) values (p_company, ws, r.cat, r.uid, r.val)
    on conflict (company_id, week_start, category) do update set user_id = excluded.user_id, value = excluded.value;
    lines := lines || (r.lbl || ': ' || initcap(split_part(r.full_name, ' ', 1))
      || case r.cat when 'arama' then ' (' || r.val || ' arama)' when 'konusma' then ' (' || round(r.val / 60) || ' dk)'
                    when 'memnuniyet' then ' (' || r.val || ')' when 'soguk' then ' (' || r.val || ' satış)' else '' end);
    if r.cat = 'ciro' then
      insert into seller_badges (company_id, user_id, badge, ref_date, note) values (p_company, r.uid, 'haftanin_yildizi', ws, to_char(ws, 'DD.MM') || '–' || to_char(we, 'DD.MM'))
      on conflict do nothing;
    end if;
    n := n + 1;
  end loop;
  if n > 0 then
    insert into notifications (company_id, user_id, title, body, link, kind)
    select p_company, p.id, '🏆 Haftanın yıldızları (' || to_char(ws, 'DD.MM') || '–' || to_char(we, 'DD.MM') || ')',
           array_to_string(lines, ' · '), '/satis-duvari', 'mvp'
      from profiles p where p.company_id = p_company and p.is_active and upper(p.full_name) <> 'WEB';
  end if;
  return n;
end $$;

create or replace function public.weekly_awards_all() returns void language plpgsql security definer set search_path = public as $$
declare c record; begin for c in select id from companies loop perform weekly_awards_run(c.id); end loop; end $$;

-- Gün sonu kişisel özet (17:00, Pzt–Cmt)
create or replace function public.day_end_summary(p_company uuid) returns int
language plpgsql security definer set search_path = public as $$
declare d date := (now() at time zone 'Europe/Istanbul')::date; tm date; u record; v_calls int; v_ans int; v_sales int; v_team int; v_hot text; n int := 0;
begin
  tm := d + case when extract(isodow from d) = 6 then 2 else 1 end;
  select count(*) into v_team from sales s where s.company_id = p_company and s.is_active and s.order_date = d and is_real_seller(s.seller_id);
  for u in select id, full_name from profiles where company_id = p_company and is_active and role = 'satisci' and upper(full_name) <> 'WEB' loop
    select count(*) filter (where direction = 'out'), count(*) filter (where direction = 'out' and duration_sec > 0)
      into v_calls, v_ans from call_logs where user_id = u.id and (started_at at time zone 'Europe/Istanbul')::date = d;
    select count(*) into v_sales from sales where seller_id = u.id and is_active and order_date = d;
    select string_agg(x.t, ', ') into v_hot from (
      select t from (
        select 1 pr, c.full_name || ' (toplantı ' || to_char(m.scheduled_at at time zone 'Europe/Istanbul', 'HH24:MI') || ')' t, m.scheduled_at o
          from meetings m join customers c on c.id = m.customer_id
         where m.seller_id = u.id and (m.scheduled_at at time zone 'Europe/Istanbul')::date = tm and m.status::text = 'planlandi'
        union all
        select 2, c.full_name || ' (beklenen satış)', e.expected_at from expected_sales e join customers c on c.id = e.customer_id
         where e.seller_id = u.id and (e.expected_at at time zone 'Europe/Istanbul')::date between d - 3 and tm and e.sale_id is null
           and e.status::text in ('bekliyor', 'ertelendi')
        union all
        select 3, c.full_name || ' (geri dönüş)', i.next_followup_at from interactions i join customers c on c.id = i.customer_id
         where i.user_id = u.id and (i.next_followup_at at time zone 'Europe/Istanbul')::date = tm and c.is_active
      ) z order by pr, o limit 3) x;
    insert into notifications (company_id, user_id, title, body, link, kind)
    values (p_company, u.id, '🌙 Günün özeti, ' || initcap(split_part(u.full_name, ' ', 1)),
            concat_ws(' · ', 'Bugün ' || v_calls || ' arama (' || v_ans || ' görüşme)', v_sales || ' satış',
                      'Ekip bugün ' || v_team || ' satış yaptı',
                      case when v_hot is not null then 'Yarın seni bekleyenler: ' || v_hot else 'Yarın için listen boş, sıcak listeye göz at 🔥' end),
            '/bugun', 'ozet');
    n := n + 1;
  end loop;
  return n;
end $$;
create or replace function public.day_end_summary_all() returns void language plpgsql security definer set search_path = public as $$
declare c record; begin for c in select id from companies loop perform day_end_summary(c.id); end loop; end $$;

-- Ana ekran verisi
create or replace function public.home_fun() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me record; v_month date := date_trunc('month', (now() at time zone 'Europe/Istanbul'))::date; v_goal numeric; v_total numeric; mgr boolean;
begin
  select id, company_id, role::text role into me from profiles where id = auth.uid();
  if not found then return null; end if;
  mgr := me.role in ('admin', 'yonetici');
  v_goal := (select coalesce(nullif(settings->'team_goals'->>to_char(v_month, 'YYYY-MM'), ''), nullif(settings->>'monthly_target', ''))::numeric from companies where id = me.company_id);
  if v_goal > 0 then
    select coalesce(sum(amount), 0) into v_total from sales where company_id = me.company_id and is_active and order_date >= v_month;
  end if;
  return jsonb_build_object(
    'goal', case when v_goal > 0 then jsonb_build_object('month', to_char(v_month, 'YYYY-MM'), 'pct', round(v_total * 100 / v_goal, 1),
              'target', case when mgr then v_goal end, 'total', case when mgr then v_total end) end,
    'streak', case when me.role = 'satisci' then seller_streak(me.id) end,
    'badges', (select coalesce(jsonb_object_agg(badge, n), '{}'::jsonb) from (select badge, count(*) n from seller_badges where user_id = me.id group by badge) b),
    'recent_badges', (select coalesce(jsonb_agg(jsonb_build_object('badge', badge, 'note', note, 'at', created_at) order by created_at desc), '[]'::jsonb)
                        from (select * from seller_badges where user_id = me.id order by created_at desc limit 6) r),
    'mvp', (select coalesce(jsonb_agg(jsonb_build_object('cat', w.category, 'name', p.full_name, 'avatar', p.avatar_url, 'color', p.color, 'value', w.value,
                     'week', w.week_start) order by array_position(array['ciro','arama','konusma','memnuniyet','soguk'], w.category)), '[]'::jsonb)
              from weekly_awards w join profiles p on p.id = w.user_id
             where w.company_id = me.company_id and w.week_start = (select max(week_start) from weekly_awards where company_id = me.company_id))
  );
end $$;

revoke execute on function public.weekly_awards_run(uuid, date), public.weekly_awards_all(), public.day_end_summary(uuid), public.day_end_summary_all(),
  public.notify_badge(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.home_fun(), public.seller_streak(uuid, date) to authenticated;

select cron.schedule('weekly-awards', '30 7 * * 1', 'select public.weekly_awards_all()');
select cron.schedule('day-end-summary', '0 14 * * 1-6', 'select public.day_end_summary_all()');
