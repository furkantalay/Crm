-- 0117 Şirket harcamaları: harcamalar (gider) + şirkete gelen para (gelir)
-- Yalnız admin ve admin'in eklediği kişiler (Merve, Selen) görür/girer. Analist dahil kimse başka göremez.

-- Erişim listesi: yalnız admin değiştirir
create table if not exists public.expense_access (
  company_id uuid not null references companies(id),
  user_id    uuid not null references profiles(id),
  added_by   uuid references profiles(id),
  created_at timestamptz not null default now(),
  primary key (company_id, user_id)
);
alter table expense_access enable row level security;
drop policy if exists ea_read on expense_access;
create policy ea_read on expense_access for select to authenticated
  using (company_id = (select current_company_id()) and ((select current_user_role()) = 'admin' or user_id = (select auth.uid())));
drop policy if exists ea_write on expense_access;
create policy ea_write on expense_access for all to authenticated
  using (company_id = (select current_company_id()) and (select current_user_role()) = 'admin')
  with check (company_id = (select current_company_id()) and (select current_user_role()) = 'admin');

create or replace function public.can_see_expenses() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(current_user_role() = 'admin', false)
      or exists (select 1 from expense_access a where a.user_id = auth.uid() and a.company_id = current_company_id())
$$;
grant execute on function public.can_see_expenses() to authenticated;

create table if not exists public.company_expenses (
  id          bigint generated always as identity primary key,
  company_id  uuid not null references companies(id),
  kind        text not null default 'gider' check (kind in ('gider','gelir')),
  amount      numeric(12,2) not null check (amount > 0),
  description text not null check (length(trim(description)) > 0),
  spent_on    date not null default (now() at time zone 'Europe/Istanbul')::date,
  is_active   boolean not null default true,
  created_by  uuid not null references profiles(id) default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists company_expenses_month on company_expenses (company_id, spent_on desc) where is_active;

alter table company_expenses enable row level security;
drop policy if exists ce_read on company_expenses;
create policy ce_read on company_expenses for select to authenticated
  using (company_id = (select current_company_id()) and (select can_see_expenses()));
drop policy if exists ce_insert on company_expenses;
create policy ce_insert on company_expenses for insert to authenticated
  with check (company_id = (select current_company_id()) and (select can_see_expenses()) and created_by = (select auth.uid()));
-- Düzeltme / pasife alma: kaydı giren kişi veya admin
drop policy if exists ce_update on company_expenses;
create policy ce_update on company_expenses for update to authenticated
  using (company_id = (select current_company_id()) and (select can_see_expenses())
         and (created_by = (select auth.uid()) or (select current_user_role()) = 'admin'))
  with check (company_id = (select current_company_id()));

create or replace function public.company_expenses_touch() returns trigger
language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  new.created_by := old.created_by;
  new.company_id := old.company_id;
  return new;
end $$;
drop trigger if exists trg_company_expenses_touch on company_expenses;
create trigger trg_company_expenses_touch before update on company_expenses
  for each row execute function company_expenses_touch();

drop trigger if exists trg_no_delete_company_expenses on company_expenses;
create trigger trg_no_delete_company_expenses before delete on company_expenses
  for each row execute function block_delete();
drop trigger if exists trg_log_company_expenses on company_expenses;
create trigger trg_log_company_expenses after insert or update or delete on company_expenses
  for each row execute function log_change();

-- Başlangıç erişimi: Dijital Bir Adam'da Merve (yönetici) ve SELEN (datacı)
insert into expense_access (company_id, user_id)
select p.company_id, p.id from profiles p join companies c on c.id = p.company_id
 where c.slug = 'dijitalbiradam' and p.is_active and p.username in ('merve', 'selendijitalbiradam')
on conflict do nothing;
