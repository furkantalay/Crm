-- Excel arşivinden gelen müşterilerde eski tablo satırlarının tüm detayları (tarih, görüşen, şehir, not, sektör) görüşme geçmişine yazılır;
-- adı yanlışlıkla satışçı adı olarak gelenlerin (ör. "ZEYNEP") gerçek adı tablodan düzeltilir.
create or replace function public.try_sheet_ts(p text) returns timestamptz language plpgsql immutable as $$
begin
  if p ~ '^\d{1,2}\.\d{1,2}\.\d{4}' then
    return to_timestamp(left(p, 19), 'DD.MM.YYYY HH24:MI:SS') at time zone 'Europe/Istanbul';
  elsif p ~ '^\d{1,2}/\d{1,2}/\d{4}' then
    return to_timestamp(regexp_replace(p, '\s*=\s*', ' '), 'DD/MM/YYYY HH24:MI')::timestamp at time zone 'Europe/Istanbul';
  end if;
  return null;
exception when others then return null;
end $$;

insert into interactions (company_id, customer_id, user_id, channel, note, created_at)
select c.company_id, c.id, null, 'Excel',
       '📄 Eski tablo kaydı (' || f.sheet || ', satır ' || f.row_no || '): ' ||
       (select string_agg(v, ' · ') from jsonb_array_elements_text(f.cells) with ordinality e(v, k)
         where trim(v) <> '' and regexp_replace(v, '\D', '', 'g') <> regexp_replace(c.phone_norm, '\D', '', 'g')
           and right(regexp_replace(v, '\D', '', 'g'), 10) <> c.phone_norm),
       coalesce(try_sheet_ts(f.cells->>5), c.created_at - interval '1 second')
  from funnel_rows f
  join customers c on c.company_id = f.company_id and c.phone_norm = f.phone_norm and c.extra ? 'excel_agent'
 where f.source = 'arsiv'
   and not exists (select 1 from interactions i where i.customer_id = c.id and i.note like '📄 Eski tablo kaydı (' || f.sheet || ', satır ' || f.row_no || ')%');

update customers c set full_name = x.nm
  from (select distinct on (c2.id) c2.id, trim(f.cells->>1) nm
          from customers c2 join funnel_rows f on f.company_id = c2.company_id and f.phone_norm = c2.phone_norm and f.source = 'arsiv'
         where c2.extra ? 'excel_agent' and upper(c2.full_name) = upper(c2.extra->>'excel_agent')
           and f.sheet in ('TÜM DATA', 'TÜM DATA sayfasının kopyası') and coalesce(trim(f.cells->>1), '') <> ''
           and upper(trim(f.cells->>1)) <> upper(c2.extra->>'excel_agent')
         order by c2.id, f.row_no desc) x
 where c.id = x.id;
