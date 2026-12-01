-- Analiz ekranı: hayalet yönetici (analist) ve admin için tek sayfada kontrol listeleri.
create or replace function public.analysis_board()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  c uuid := current_company_id();
  v_today date := (now() at time zone 'Europe/Istanbul')::date;
  v_from timestamptz := (v_today::timestamp at time zone 'Europe/Istanbul');
  r jsonb := '{}'::jsonb;
begin
  if current_user_role() not in ('admin','analist') then
    raise exception 'Yetkiniz yok';
  end if;

  -- 1) Atanmış ama 2 saattir hiç dokunulmamış yeni datalar (son 3 gün)
  r := r || jsonb_build_object('untouched', coalesce((
    select jsonb_agg(x order by x->>'assigned_at') from (
      select jsonb_build_object('id', cu.id, 'name', cu.full_name, 'seller', p.full_name,
             'assigned_at', cu.assigned_at) x
      from customers cu join profiles p on p.id = cu.assigned_to
      where cu.company_id = c and cu.is_active and is_real_seller(cu.assigned_to)
        and cu.first_touch_at is null
        and cu.assigned_at between now() - interval '3 days' and now() - interval '2 hours'
      order by cu.assigned_at limit 60) s), '[]'::jsonb));

  -- 2) 7+ gündür dokunulmamış datalar, satışçı bazında
  r := r || jsonb_build_object('stale', coalesce((
    select jsonb_agg(jsonb_build_object('seller', p.full_name, 'n', s.n) order by s.n desc) from (
      select cu.assigned_to, count(*) n from customers cu
      where cu.company_id = c and cu.is_active and is_real_seller(cu.assigned_to)
        and coalesce(cu.last_action_at, cu.assigned_at, cu.created_at) < now() - interval '7 days'
        and cu.assigned_at > now() - interval '60 days'
      group by 1) s join profiles p on p.id = s.assigned_to), '[]'::jsonb));

  -- 3) Atanmamış aktif data sayısı
  r := r || jsonb_build_object('unassigned', (
    select count(*) from customers where company_id = c and is_active and assigned_to is null and applied_at > now() - interval '30 days'));

  -- 4) Bugün/dün notu boş veya çok kısa görüşmeler
  r := r || jsonb_build_object('thin_notes', coalesce((
    select jsonb_agg(x) from (
      select jsonb_build_object('id', cu.id, 'name', cu.full_name, 'seller', p.full_name,
             'at', i.created_at, 'note', left(coalesce(i.note,''), 60)) x
      from interactions i join customers cu on cu.id = i.customer_id join profiles p on p.id = i.user_id
      where i.company_id = c and i.created_at >= v_from - interval '1 day' and is_real_seller(i.user_id)
        and length(trim(coalesce(i.note,''))) < 15 and not is_routing_note(i.note)
      order by i.created_at desc limit 60) s), '[]'::jsonb));

  -- 5) "Dönüş yapacak / düşünecek" deyip takip tarihi koymayanlar
  r := r || jsonb_build_object('no_followup', coalesce((
    select jsonb_agg(x) from (
      select jsonb_build_object('id', cu.id, 'name', cu.full_name, 'seller', p.full_name,
             'at', i.created_at, 'note', left(i.note, 80)) x
      from interactions i join customers cu on cu.id = i.customer_id join profiles p on p.id = i.user_id
      where i.company_id = c and i.created_at >= v_from - interval '1 day' and is_real_seller(i.user_id)
        and i.next_followup_at is null
        and i.note ~* '(dönüş|donus|arayacak|düşünecek|dusunecek|tekrar ara|sonra ara|bilgi verecek)'
      order by i.created_at desc limit 60) s), '[]'::jsonb));

  -- 6) Gecikmiş açık görevler
  r := r || jsonb_build_object('overdue_tasks', coalesce((
    select jsonb_agg(x) from (
      select jsonb_build_object('id', t.id, 'title', t.title, 'who', p.full_name, 'due_at', t.due_at,
             'customer_id', t.customer_id) x
      from tasks t join profiles p on p.id = t.assignee
      where t.company_id = c and t.status = 'acik' and t.due_at < now() and p.is_active
      order by t.due_at limit 80) s), '[]'::jsonb));

  -- 7) Son 7 gün liste fiyatının altındaki satışlar (tutar gösterilir, sadece admin/analist görür)
  r := r || jsonb_build_object('discounts', coalesce((
    select jsonb_agg(x) from (
      select jsonb_build_object('sale_id', s.id, 'customer_id', s.customer_id, 'name', cu.full_name,
             'seller', p.full_name, 'date', s.order_date, 'amount', s.amount, 'list', l.list,
             'pct', round(100 * (l.list - s.amount) / l.list)) x
      from sales s
      join lateral (select sum(pr.list_price) list from sale_products sp join products pr on pr.id = sp.product_id
                    where sp.sale_id = s.id) l on true
      left join customers cu on cu.id = s.customer_id left join profiles p on p.id = s.seller_id
      where s.company_id = c and s.is_active and s.order_date >= v_today - 7
        and coalesce(l.list, 0) > 0 and s.amount < l.list
      order by s.order_date desc limit 60) q), '[]'::jsonb));

  -- 8) Dekont sorunları (son 7 gün)
  r := r || jsonb_build_object('receipts', coalesce((
    select jsonb_agg(x) from (
      select jsonb_build_object('id', pr.id, 'customer_id', pr.customer_id, 'name', cu.full_name,
             'who', p.full_name, 'at', pr.created_at, 'status', pr.check_status) x
      from payment_receipts pr left join customers cu on cu.id = pr.customer_id
      left join profiles p on p.id = pr.uploaded_by
      where pr.company_id = c and pr.created_at >= now() - interval '7 days'
        and pr.check_status in ('uyusmazlik','okunamadi','bekliyor')
      order by pr.created_at desc limit 40) q), '[]'::jsonb));

  -- 9) Cevapsız çağrı özeti (bugün + dün)
  r := r || jsonb_build_object('missed', missed_call_stats(c, v_today - 1, v_today));

  -- 10) Bugünkü satışçı tablosu
  r := r || jsonb_build_object('today', coalesce((
    select jsonb_agg(x order by (x->>'calls')::int desc) from (
      select jsonb_build_object(
        'seller', p.full_name,
        'calls', (select count(*) from call_logs cl join customers cu on cu.id = cl.customer_id
                  where cl.company_id = c and cl.started_at >= v_from and cu.assigned_to = p.id),
        'notes', (select count(*) from interactions i where i.company_id = c and i.user_id = p.id
                  and i.created_at >= v_from and not is_routing_note(i.note)),
        'new_assigned', (select count(*) from customers cu where cu.company_id = c and cu.assigned_to = p.id
                  and cu.assigned_at >= v_from),
        'new_touched', (select count(*) from customers cu where cu.company_id = c and cu.assigned_to = p.id
                  and cu.assigned_at >= v_from and cu.first_touch_at is not null),
        'sales', (select count(*) from sales s where s.company_id = c and s.seller_id = p.id
                  and s.is_active and s.order_date = v_today),
        'last_seen', p.last_seen_at) x
      from profiles p where p.company_id = c and p.is_active and is_real_seller(p.id)) q), '[]'::jsonb));

  return r;
end $$;

revoke all on function public.analysis_board() from public;
grant execute on function public.analysis_board() to authenticated;
