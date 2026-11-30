-- Web sitesi (sistemler.io) siparişleri: otomasyon webhook'u -> web-order-ingest edge function -> web_order_ingest() -> CRM satışı (WEB)
-- Canlıda uygulanmış hali; token repoya yazılmaz (rastgele üretilir, admin Ayarlar sayfasında görür).
create table if not exists public.web_order_events (
  id bigint generated always as identity primary key,
  company_id uuid not null references companies(id),
  ext_id text,
  payload jsonb not null,
  result jsonb,
  sale_id bigint references sales(id),
  created_at timestamptz not null default now()
);
create unique index if not exists web_order_events_ext on web_order_events (company_id, ext_id) where ext_id is not null and sale_id is not null;
alter table web_order_events enable row level security;
drop policy if exists woe_read on web_order_events;
create policy woe_read on web_order_events for select to authenticated
  using (company_id = (select current_company_id()) and (select current_user_role()) in ('admin'));

insert into sync_control (name, token) values ('web_orders', encode(gen_random_bytes(24), 'hex'))
on conflict (name) do nothing;

create or replace function public.web_order_url() returns text language sql stable security definer set search_path to 'public' as $$
  select case when (select current_user_role()) = 'admin'
    then 'https://unlcqrfaawhqzkgwzdbu.supabase.co/functions/v1/web-order-ingest?t=' || (select token from sync_control where name = 'web_orders') end;
$$;
revoke execute on function public.web_order_url() from public, anon;
grant execute on function public.web_order_url() to authenticated;
-- web_order_ingest(uuid,jsonb): bkz. canlı tanım (pg_get_functiondef)
