-- Ödeme dekontları: satış (müşteri sayfası) ve reklam yönetimi (marka) ödemeleri.
-- Dosyalar gizli "receipts" kovasında: <şirket>/<satis|reklam>/<müşteri ya da marka id>/<dosya>.
-- Yapay zekâ dekonttaki tutarı, tarihi, gönderen adını okur ve kayıtla karşılaştırır; uyuşmazlık patrona bildirilir.
-- Reklam dekontu yüklenince o marka için açık "Ödeme ne oldu?" görevi dekontla kapanır.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('receipts', 'receipts', false, 10485760, array['image/jpeg','image/png','image/webp','application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create table if not exists payment_receipts (
  id bigserial primary key,
  company_id uuid not null references companies(id) on delete cascade,
  kind text not null check (kind in ('satis','reklam')),
  customer_id bigint references customers(id) on delete cascade,
  sale_id bigint references sales(id) on delete set null,
  ad_client_id bigint references ad_clients(id) on delete cascade,
  period date,
  declared_amount numeric,
  path text not null unique,
  file_name text,
  mime text,
  size_bytes int,
  sha256 text,
  uploaded_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  check_status text not null default 'bekliyor' check (check_status in ('bekliyor','uygun','uyusmazlik','okunamadi')),
  check_result jsonb,
  checked_at timestamptz,
  constraint receipt_target check ((kind = 'satis' and customer_id is not null) or (kind = 'reklam' and ad_client_id is not null))
);
create index if not exists payment_receipts_customer on payment_receipts (customer_id, created_at desc);
create index if not exists payment_receipts_ad on payment_receipts (ad_client_id, created_at desc);
create index if not exists payment_receipts_company on payment_receipts (company_id, created_at desc);
create index if not exists payment_receipts_hash on payment_receipts (company_id, sha256);

alter table payment_receipts enable row level security;
drop policy if exists receipts_read on payment_receipts;
create policy receipts_read on payment_receipts for select to authenticated using (
  company_id = (select current_company_id())
  and case when kind = 'satis' then exists (select 1 from customers c where c.id = payment_receipts.customer_id)
           else exists (select 1 from ad_clients a where a.id = payment_receipts.ad_client_id) end);
drop policy if exists receipts_insert on payment_receipts;
create policy receipts_insert on payment_receipts for insert to authenticated with check (
  company_id = (select current_company_id()) and uploaded_by = (select auth.uid())
  and check_status = 'bekliyor' and check_result is null
  and case when kind = 'satis' then exists (select 1 from customers c where c.id = payment_receipts.customer_id)
             and (sale_id is null or exists (select 1 from sales s where s.id = payment_receipts.sale_id and s.customer_id = payment_receipts.customer_id))
           else exists (select 1 from ad_clients a where a.id = payment_receipts.ad_client_id) end);
drop policy if exists receipts_delete on payment_receipts;
create policy receipts_delete on payment_receipts for delete to authenticated using (
  company_id = (select current_company_id()) and (select current_user_role()) in ('admin','yonetici'));

drop policy if exists receipts_obj_insert on storage.objects;
create policy receipts_obj_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'receipts' and (storage.foldername(name))[1] = (select public.current_company_id())::text
  and case (storage.foldername(name))[2]
        when 'satis' then exists (select 1 from public.customers c where c.id::text = (storage.foldername(name))[3])
        when 'reklam' then exists (select 1 from public.ad_clients a where a.id::text = (storage.foldername(name))[3])
        else false end);
drop policy if exists receipts_obj_read on storage.objects;
create policy receipts_obj_read on storage.objects for select to authenticated using (
  bucket_id = 'receipts' and exists (select 1 from public.payment_receipts r where r.path = storage.objects.name));
drop policy if exists receipts_obj_delete on storage.objects;
create policy receipts_obj_delete on storage.objects for delete to authenticated using (
  bucket_id = 'receipts' and (storage.foldername(name))[1] = (select public.current_company_id())::text
  and (select public.current_user_role()) in ('admin','yonetici'));

-- Reklam dekontu yüklenince: o markanın açık "Ödeme ne oldu?" görevi kapanır, patrona bildirim gider.
create or replace function receipt_after_insert() returns trigger
language plpgsql security definer set search_path = public as $$
declare a ad_clients%rowtype; t record; v_up text; v_note text; p record;
begin
  if new.kind <> 'reklam' then return new; end if;
  select * into a from ad_clients where id = new.ad_client_id;
  select full_name into v_up from profiles where id = new.uploaded_by;
  v_note := 'Dekont yüklendi: ' || coalesce(to_char(coalesce(new.declared_amount, a.monthly_fee), 'FM999G999G990') || ' ₺', '')
            || coalesce(' (' || to_char(new.period, 'MM.YYYY') || ')', '');
  for t in select id, created_by from tasks
           where company_id = new.company_id and status = 'acik' and source = 'odeme_takip'
             and title = 'Ödeme ne oldu? ' || a.brand loop
    update tasks set status = 'yapildi', done_at = now(), done_note = v_note || ' · ' || coalesce(v_up, ''),
           updates = updates || jsonb_build_array(jsonb_build_object('at', now(), 'note', v_note))
    where id = t.id;
  end loop;
  for p in select id from profiles where company_id = new.company_id and is_active and role = 'admin' and owner_alerts loop
    insert into notifications (company_id, user_id, title, body, link, kind)
    values (new.company_id, p.id, '💳 Reklam ödemesi dekontu: ' || a.brand, concat_ws(' · ', v_note, v_up), '/dekontlar', 'odeme');
  end loop;
  return new;
end $$;
drop trigger if exists receipt_after_insert on payment_receipts;
create trigger receipt_after_insert after insert on payment_receipts for each row execute function receipt_after_insert();

-- Yapay zekâ kontrolü için bağlam (edge function servis anahtarıyla çağırır)
create or replace function receipt_context(p_id bigint) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', r.id, 'company_id', r.company_id, 'kind', r.kind, 'path', r.path, 'mime', r.mime, 'sha256', r.sha256,
    'declared_amount', r.declared_amount, 'period', r.period, 'created_at', r.created_at,
    'sale_amount', s.amount, 'sale_date', s.order_date, 'payer_name', s.payer_name,
    'customer_name', c.full_name, 'brand', a.brand, 'ad_notes', a.notes, 'monthly_fee', a.monthly_fee,
    'duplicate_of', (select min(o.id) from payment_receipts o where o.company_id = r.company_id and o.id <> r.id and o.sha256 = r.sha256),
    'receivers', coalesce((select settings->'receipt_receivers' from companies where id = r.company_id), '[]'::jsonb))
  from payment_receipts r
  left join sales s on s.id = r.sale_id
  left join customers c on c.id = r.customer_id
  left join ad_clients a on a.id = r.ad_client_id
  where r.id = p_id;
$$;
revoke execute on function receipt_context(bigint) from public, anon, authenticated;

create or replace function receipt_ref_duplicate(p_id bigint, p_ref text) returns bigint
language sql stable security definer set search_path = public as $$
  select min(o.id) from payment_receipts o join payment_receipts r on r.id = p_id
  where o.company_id = r.company_id and o.id <> r.id and nullif(trim(p_ref), '') is not null
    and o.check_result->>'islem_no' = trim(p_ref);
$$;
revoke execute on function receipt_ref_duplicate(bigint, text) from public, anon, authenticated;

create or replace function receipt_check_save(p_id bigint, p_status text, p_result jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare r payment_receipts%rowtype; v_name text; v_up text; p record;
begin
  update payment_receipts set check_status = p_status, check_result = p_result, checked_at = now()
  where id = p_id returning * into r;
  if not found or p_status <> 'uyusmazlik' then return; end if;
  select coalesce(c.full_name, a.brand) into v_name from payment_receipts x
    left join customers c on c.id = x.customer_id left join ad_clients a on a.id = x.ad_client_id where x.id = p_id;
  select full_name into v_up from profiles where id = r.uploaded_by;
  for p in select id from profiles where company_id = r.company_id and is_active and role = 'admin' and owner_alerts loop
    insert into notifications (company_id, user_id, customer_id, title, body, link, kind)
    values (r.company_id, p.id, r.customer_id, '⚠️ Dekont kayıtla uyuşmuyor',
            concat_ws(' · ', v_name, v_up, p_result->>'ozet'), '/dekontlar', 'odeme');
  end loop;
end $$;
revoke execute on function receipt_check_save(bigint, text, jsonb) from public, anon, authenticated;
