-- Excel arşivindeki biri formu yeniden doldurursa (canlı tablo satırı) "Eski Data/Excel" olarak kalmasın: yeni gelen olur.
create or replace function public.funnel_row_revive_archive() returns trigger language plpgsql security definer set search_path = public as $$
declare v_type uuid;
begin
  if new.source <> 'canli' or new.customer_id is null then return new; end if;
  if tg_op = 'UPDATE' and old.customer_id is not distinct from new.customer_id then return new; end if;
  select id into v_type from lookups where company_id = new.company_id and category = 'data_type'
     and label = case when new.sheet = 'ANA HAT DATA' then 'Anahat' else 'Form' end limit 1;
  update customers c set
      extra = (coalesce(c.extra, '{}'::jsonb) - 'kaynak') || jsonb_build_object('arsivden_dondu', now()::text),
      data_type_id = coalesce(v_type, c.data_type_id),
      applied_at = greatest(coalesce(c.applied_at, new.first_seen_at), new.first_seen_at)
   where c.id = new.customer_id and c.extra->>'kaynak' = 'excel_arsiv';
  return new;
end $$;
drop trigger if exists funnel_rows_revive on funnel_rows;
create trigger funnel_rows_revive after insert or update of customer_id on funnel_rows for each row execute function funnel_row_revive_archive();

-- Mevcut 3 kişi düzeltildi (Necla, Tubanur ve 1 Aralık Ana Hat kaydı)
update customers c set
    extra = (coalesce(c.extra, '{}'::jsonb) - 'kaynak') || jsonb_build_object('arsivden_dondu', now()::text),
    data_type_id = (select id from lookups l where l.company_id = c.company_id and l.category = 'data_type'
                    and l.label = case when f.sheet = 'ANA HAT DATA' then 'Anahat' else 'Form' end limit 1),
    applied_at = f.first_seen_at
from funnel_rows f
where f.company_id = c.company_id and f.phone_norm = c.phone_norm and f.source = 'canli'
  and c.extra->>'kaynak' = 'excel_arsiv' and c.is_active;
