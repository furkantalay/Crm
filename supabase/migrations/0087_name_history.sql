-- İsim değişikliği geçmişi: "İsimsiz (Ana Hat)" → "Sezer Demir" kim, ne zaman, nasıl değiştirdi
create table if not exists public.customer_name_history (
  id bigserial primary key,
  company_id uuid not null references companies(id),
  customer_id bigint not null references customers(id) on delete cascade,
  old_name text,
  new_name text not null,
  changed_by uuid references profiles(id),
  source text not null default 'elle',   -- elle | nottan | sistem
  created_at timestamptz not null default now()
);
create index if not exists customer_name_history_cust on public.customer_name_history (customer_id, created_at desc);
alter table public.customer_name_history enable row level security;
drop policy if exists cnh_read on public.customer_name_history;
create policy cnh_read on public.customer_name_history for select to authenticated
  using (company_id = (select current_company_id())
         and exists (select 1 from customers c where c.id = customer_id));  -- müşteriyi görebilen geçmişi de görür

create or replace function public.log_customer_name_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.full_name is distinct from old.full_name then
    insert into customer_name_history (company_id, customer_id, old_name, new_name, changed_by, source)
    values (new.company_id, new.id, old.full_name, new.full_name, auth.uid(),
            coalesce(nullif(current_setting('app.name_source', true), ''),
                     case when auth.uid() is null then 'sistem' else 'elle' end));
  end if;
  return new;
end $$;

drop trigger if exists trg_log_customer_name_change on customers;
create trigger trg_log_customer_name_change after update of full_name on customers
for each row execute function log_customer_name_change();

-- Nottan otomatik isim alan fonksiyonlar kaynağı "nottan" olarak işaretlesin
do $$ begin
  execute replace(pg_get_functiondef('customer_name_from_interaction()'::regprocedure),
    'if v_name is null then return new; end if;',
    'if v_name is null then return new; end if;
  perform set_config(''app.name_source'', ''nottan'', true);');
  execute replace(pg_get_functiondef('customer_name_from_text(bigint,text)'::regprocedure),
    'if v_name is null then return null; end if;',
    'if v_name is null then return null; end if;
  perform set_config(''app.name_source'', ''nottan'', true);');
end $$;

-- Bugün nottan otomatik isimlendirilen kayıtlar için geçmiş satırı (eski isim kesin bilinmiyor)
insert into customer_name_history (company_id, customer_id, old_name, new_name, changed_by, source, created_at)
select c.company_id, c.id, case when c.extra ? 'anahat_row' then 'İsimsiz (Ana Hat)' end,
       c.full_name, null, 'nottan', now()
from customers c
where (c.extra->>'isim_nottan') = 'true'
  and not exists (select 1 from customer_name_history h where h.customer_id = c.id);

-- Canlıda düzeltildi: toplu isimlendirmeler (1.12.2026) kaynak "sistem", kişi boş;
-- 37514 için Aynur'un notu (nottan) olarak işlendi.
