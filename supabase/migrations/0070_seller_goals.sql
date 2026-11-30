-- Kişisel aylık satış hedefi (ekip hedefinin yanında); %50 ve %100'de kişiye kutlama
create table if not exists public.seller_goals (
  company_id uuid not null references companies(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  month date not null,
  amount numeric not null check (amount > 0),
  hit_50 timestamptz, hit_100 timestamptz,
  primary key (user_id, month)
);
alter table seller_goals enable row level security;
drop policy if exists sg_read on seller_goals;
create policy sg_read on seller_goals for select to authenticated
  using (company_id = (select current_company_id()) and (user_id = auth.uid() or (select current_user_role()) in ('admin', 'yonetici')));
drop policy if exists sg_write on seller_goals;
create policy sg_write on seller_goals for all to authenticated
  using (company_id = (select current_company_id()) and (select current_user_role()) in ('admin', 'yonetici'))
  with check (company_id = (select current_company_id()) and (select current_user_role()) in ('admin', 'yonetici'));
-- gamify_personal_goal() tetikleyicisi ve home_fun().my_goal: canlı tanım (pg_get_functiondef)
