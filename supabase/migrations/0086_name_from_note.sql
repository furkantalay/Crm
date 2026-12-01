-- "İsimsiz (Ana Hat)" gibi isimsiz kayıtlarda isim, görüşme notundan otomatik alınır;
-- satışçı ya da ofis personeli ismi elle de düzeltebilir. (Canlıya uygulandı.)
create or replace function public.is_placeholder_name(p text) returns boolean
language sql immutable as $$
  select p is null or trim(p) = '' or p ~* '^\s*(İsimsiz|isimsiz|ISIMSIZ|ana ?hat|anahat|bilinmiyor|-)\y'
$$;

create or replace function public.name_from_note(p_note text) returns text
language plpgsql immutable as $$
declare
  t text := trim(regexp_replace(coalesce(p_note, ''), '^🎙\s*', ''));
  m text[];
  cand text;
  w text := '(?:[A-ZÇĞİÖŞÜ][a-zçğıöşü]+|[A-ZÇĞİÖŞÜ]{2,})';
begin
  if t = '' then return null; end if;
  m := regexp_match(t, '(?:^|\s)(?:[Aa]d[ıi]|[İIi]smi|[İIi]sim|[Aa]d [Ss]oyad[ıi]?)\s*[:\-]?\s*(' || w || '(?:\s+' || w || '){0,2})');
  if m is not null then cand := m[1]; end if;
  if cand is null then
    cand := trim(split_part(regexp_replace(t, '\s*(//|\||–|—| - |,|\.|\n|:)\s*', '§', 'g'), '§', 1));
    if cand !~ '^[A-ZÇĞİÖŞÜ][a-zçğıöşü]+(\s+[A-ZÇĞİÖŞÜ][a-zçğıöşü]+){1,2}$' then cand := null; end if;
  end if;
  if cand is null then return null; end if;
  if lower(cand) ~ '(müşteri|musteri|kamu|aranacak|ulaşılamadı|ulasilamadi|telefon|açmadı|acmadi|meşgul|bilgi|eğitim|egitim|fiyat|dönüş|donus|olumlu|olumsuz|yarın|bugün|sekreter|numara|cevap|hat\y|anahat|tekrar|müsait|musait|arıycak|arayacak|yanlış|başka|link|kapattı|aranmıyo|görüşelim)' then
    return null;
  end if;
  return left(cand, 80);
end $$;

create or replace function public.customer_name_from_interaction() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_name text;
begin
  if new.note is null or is_routing_note(new.note) then return new; end if;
  v_name := name_from_note(new.note);
  if v_name is null then return new; end if;
  update customers set full_name = v_name,
         extra = coalesce(extra, '{}'::jsonb) || jsonb_build_object('isim_nottan', true)
   where id = new.customer_id and is_placeholder_name(full_name);
  return new;
exception when others then return new;
end $$;

drop trigger if exists trg_customer_name_from_interaction on interactions;
create trigger trg_customer_name_from_interaction after insert on interactions
for each row execute function customer_name_from_interaction();

-- Sesli notun ham metninden ("adı sezer demir") isim
create or replace function public.customer_name_from_text(p_id bigint, p_text text) returns text
language plpgsql security definer set search_path = public as $$
declare v_name text := name_from_note(p_text); m text[];
begin
  if v_name is null then
    m := regexp_match(lower(coalesce(p_text,'')), '(?:^|\s)(?:adı|adi|ismi|isim|ad soyad[ıi]?)\s*[:\-]?\s*([a-zçğıöşü]{2,}(?:\s+[a-zçğıöşü]{2,})?)');
    if m is not null and m[1] !~ '\y(müşteri|kamu|aranacak|yarın|bugün|bilgi|eğitim|fiyat|dönüş|olumlu|olumsuz|tekrar|müsait|ne|yok|bilmiyorum|söylemedi|vermedi)\y' then
      v_name := initcap(m[1]);
    end if;
  end if;
  if v_name is null then return null; end if;
  update customers set full_name = v_name, extra = coalesce(extra,'{}'::jsonb) || '{"isim_nottan":true}'
   where id = p_id and company_id = current_company_id() and is_placeholder_name(full_name)
     and (assigned_to = auth.uid() or current_user_role() not in ('satisci','analist'));
  return case when found then v_name end;
end $$;
revoke all on function public.customer_name_from_text(bigint, text) from public;
grant execute on function public.customer_name_from_text(bigint, text) to authenticated;

create or replace function public.customer_set_name(p_id bigint, p_name text) returns text
language plpgsql security definer set search_path = public as $$
declare v_name text := left(trim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')), 80);
begin
  if length(v_name) < 2 then raise exception 'İsim çok kısa'; end if;
  if current_user_role() = 'analist' then raise exception 'Yetkiniz yok'; end if;
  update customers set full_name = v_name
   where id = p_id and company_id = current_company_id()
     and (assigned_to = auth.uid() or current_user_role() <> 'satisci');
  if not found then raise exception 'Bu datayı düzenleyemezsiniz'; end if;
  return v_name;
end $$;
revoke all on function public.customer_set_name(bigint, text) from public;
grant execute on function public.customer_set_name(bigint, text) to authenticated;
