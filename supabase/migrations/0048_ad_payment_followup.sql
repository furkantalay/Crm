-- Reklam yönetimi ödeme takibi: her müşterinin aylık ödeme gününde Furkan Bey'e bildirim,
-- sorumlu personele (Selen) Furkan Bey adına takipli görev ("Ödeme ne oldu?") — açıklama zorunlu, 30 dk'da bir sorulur.

alter table ad_clients add column if not exists payment_day int check (payment_day between 1 and 31);
alter table ad_clients add column if not exists last_payment_check date;
update ad_clients set payment_day = extract(day from started_at)::int where payment_day is null and started_at is not null;

-- Ödeme günü boşsa başlangıç tarihinin günü
create or replace function ad_clients_default_payday() returns trigger language plpgsql as $$
begin
  if new.payment_day is null and new.started_at is not null then new.payment_day := extract(day from new.started_at)::int; end if;
  return new;
end $$;
drop trigger if exists ad_clients_default_payday on ad_clients;
create trigger ad_clients_default_payday before insert or update on ad_clients for each row execute function ad_clients_default_payday();

-- Sorumlu personel ve patron (ayarlarda değiştirilebilir)
update companies set settings = settings || jsonb_build_object(
  'ad_payment_owner', '1d09faad-d741-43d0-9cf1-7f8f5eed5a85',   -- Selen
  'ad_payment_boss',  '8a858291-258e-45d1-9dd9-2c02d05d93ad')   -- Furkan
where id = '7d11b3ec-2a90-4714-beb6-d3fc88a7668b';

create or replace function ad_payment_checks() returns int
language plpgsql security definer set search_path = public as $$
declare
  v_today date := (now() at time zone 'Europe/Istanbul')::date;
  v_dates date[];
  a record; c record; n int := 0; v_due date; v_owner uuid; v_boss uuid; v_owner_name text; money text := 'FM999G999G990';
begin
  if extract(isodow from v_today) = 7 then return 0; end if;               -- pazar kapalı
  v_dates := case when extract(isodow from v_today) = 1 then array[v_today - 1, v_today] else array[v_today] end; -- pazartesi: pazarın ödemeleri de
  for c in select id, settings from companies loop
    v_owner := nullif(c.settings->>'ad_payment_owner', '')::uuid;
    v_boss  := nullif(c.settings->>'ad_payment_boss', '')::uuid;
    if v_boss is null then continue; end if;
    select split_part(full_name, ' ', 1) into v_owner_name from profiles where id = v_owner and is_active;
    for a in
      select ac.*, d.due
        from ad_clients ac
        cross join lateral (
          select x.d due from unnest(v_dates) x(d)
           where ac.payment_day is not null
             and extract(day from x.d)::int = least(ac.payment_day, extract(day from (date_trunc('month', x.d) + interval '1 month - 1 day'))::int)
        ) d
       where ac.company_id = c.id and ac.is_active and ac.status = 'devam'
         and (ac.ended_at is null or ac.ended_at >= d.due)
         and (ac.last_payment_check is null or ac.last_payment_check < d.due)
    loop
      -- Patrona bildirim
      insert into notifications (company_id, user_id, title, body, link, kind)
      values (c.id, v_boss, '💳 Ödeme günü: ' || a.brand || ' · ' || to_char(a.monthly_fee, money) || ' ₺',
              case when a.is_admin_private then 'Özel kayıt; personele sorulmadı.'
                   when v_owner_name is null then 'Sorumlu personel tanımlı değil.'
                   else v_owner_name || ' Hanım''a sizin adınıza soruldu; cevabı gelince bildirim alacaksınız.' end,
              '/reklam-yonetimi', 'gorev');
      -- Sorumluya patron adına takipli görev (özel kayıtlar hariç)
      if not a.is_admin_private and v_owner_name is not null then
        insert into tasks (company_id, created_by, assignee, title, details, due_at, source, nag_minutes)
        values (c.id, v_boss, v_owner, 'Ödeme ne oldu? ' || a.brand,
                'Bugün ' || a.brand || ' reklam yönetimi aylık ödeme günü (' || to_char(a.monthly_fee, money) || ' ₺, her ayın ' || a.payment_day || '''i). '
                || 'Ödeme alındı mı? Alınmadıysa müşteri ne dedi, ne zaman ödeyecek? Görevi kapatırken açıklama yazmak zorunlu; Furkan Bey bekliyor.',
                (a.due + time '17:00') at time zone 'Europe/Istanbul', 'odeme_takip', 30);
      end if;
      update ad_clients set last_payment_check = a.due where id = a.id;
      n := n + 1;
    end loop;
  end loop;
  return n;
end $$;
revoke execute on function ad_payment_checks() from public, anon, authenticated;

select cron.unschedule('ad-payment-check') where exists (select 1 from cron.job where jobname = 'ad-payment-check');
select cron.schedule('ad-payment-check', '5 7 * * *', 'select public.ad_payment_checks()');  -- 10:05 İstanbul
