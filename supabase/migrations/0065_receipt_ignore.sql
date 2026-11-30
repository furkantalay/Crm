-- Dekont uyuşmazlığı: yönetici/admin "Yoksay" diyebilir; satışçının ve yöneticinin ekranında "Yoksayıldı" görünür.
alter table payment_receipts add column if not exists ignored_by uuid references profiles(id);
alter table payment_receipts add column if not exists ignored_at timestamptz;
alter table payment_receipts add column if not exists ignore_note text;
alter table payment_receipts drop constraint if exists payment_receipts_check_status_check;
alter table payment_receipts add constraint payment_receipts_check_status_check
  check (check_status = any (array['bekliyor','uygun','uyusmazlik','okunamadi','yoksayildi']));

create or replace function public.receipt_ignore(p_id bigint, p_note text default null, p_undo boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare r payment_receipts%rowtype; v_me text; v_name text;
begin
  if (select current_user_role()) not in ('admin', 'yonetici') then raise exception 'YETKI'; end if;
  select * into r from payment_receipts where id = p_id and company_id = (select current_company_id());
  if not found then raise exception 'BULUNAMADI'; end if;
  select full_name into v_me from profiles where id = auth.uid();
  if p_undo then
    if r.check_status <> 'yoksayildi' then return; end if;
    update payment_receipts set check_status = coalesce(r.check_result->>'onceki_durum', 'uyusmazlik'),
      ignored_by = null, ignored_at = null, ignore_note = null where id = p_id;
    return;
  end if;
  if r.check_status not in ('uyusmazlik', 'okunamadi') then raise exception 'DURUM'; end if;
  update payment_receipts set check_status = 'yoksayildi', ignored_by = auth.uid(), ignored_at = now(),
    ignore_note = nullif(trim(p_note), ''),
    check_result = coalesce(check_result, '{}'::jsonb) || jsonb_build_object('onceki_durum', r.check_status)
  where id = p_id;
  select coalesce(c.full_name, a.brand) into v_name from payment_receipts x
    left join customers c on c.id = x.customer_id left join ad_clients a on a.id = x.ad_client_id where x.id = p_id;
  if r.uploaded_by is not null and r.uploaded_by <> auth.uid() then
    insert into notifications (company_id, user_id, customer_id, title, body, link, kind)
    values (r.company_id, r.uploaded_by, r.customer_id, '✅ Dekont uyarısı yoksayıldı',
            concat_ws(' · ', v_name, v_me || ' sorun yok dedi', nullif(trim(p_note), '')),
            case when r.customer_id is not null then '/datalar/' || r.customer_id else '/dekontlar' end, 'odeme');
  end if;
end $$;
revoke execute on function public.receipt_ignore(bigint, text, boolean) from public, anon;
grant execute on function public.receipt_ignore(bigint, text, boolean) to authenticated;

-- yoksayılan dekont yeniden kontrolde ezilmesin
do $$ begin
  execute replace(pg_get_functiondef('public.receipt_check_save'::regproc),
    E'  if not found then return; end if;\n  select e into acc',
    E'  if not found or r.check_status = ''yoksayildi'' then return; end if;\n  select e into acc');
end $$;
