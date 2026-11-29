-- Google yorumlarını memnuniyet aramalarıyla eşleştirme.
-- Windsor.ai her gün Google İşletme Profili yorumlarını ayrı bir şemaya (windsor.gmb_reviews) yazar.
-- Windsor yalnızca bu şemaya erişen kısıtlı bir rol (windsor_writer) ile bağlanır; müşteri tablolarını göremez.
-- Rolün şifresini Furkan Supabase SQL editöründe kendisi belirler: alter role windsor_writer with login password '...';

create schema if not exists windsor;
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'windsor_writer') then
    create role windsor_writer nologin;
  end if;
end $$;
revoke all on schema public from windsor_writer;
grant usage, create on schema windsor to windsor_writer;
grant windsor_writer to postgres;  -- fonksiyonlar Windsor'un oluşturduğu tabloyu okuyabilsin

alter table satisfaction_calls
  add column if not exists review_id text,
  add column if not exists review_matched_at timestamptz;

-- İsim benzerliği: ortak kelime sayısı (3+ harf, Türkçe karakterler sadeleştirilmiş)
create or replace function name_tokens(p text) returns text[]
language sql immutable as $$
  select coalesce(array_agg(distinct t), '{}') from unnest(regexp_split_to_array(
    lower(translate(coalesce(p, ''), 'İIŞĞÜÖÇışğüöç', 'iisguocisguoc')), '[^a-z0-9]+')) t
  where length(t) >= 3;
$$;

create or replace function name_overlap(a text, b text) returns int
language sql immutable as $$
  select count(*)::int from (select unnest(name_tokens(a)) intersect select unnest(name_tokens(b))) x;
$$;

-- Her gün: son 30 günün yorumlarını, yorum istenmiş ve henüz "yorum yaptı" olmamış memnuniyet kayıtlarıyla eşleştirir.
-- Eşleşme: yorum, kaydın güncellenmesinden 0–21 gün sonra yazılmış ve ad-soyaddan en az iki kelime ya da (tek kelimelik
-- Google adı ise) o kelime müşterinin adıyla aynı. Birden çok aday varsa eşleştirmez (yanlış kişiye yazmamak için).
create or replace function google_review_match() returns int
language plpgsql security definer set search_path = public as $$
declare r record; v_sc record; v_n int := 0; v_cnt int; p record;
begin
  if to_regclass('windsor.gmb_reviews') is null then return 0; end if;
  for r in execute $q$
    select distinct on (review_id) review_id::text rid, review_reviewer::text who, review_create_time::timestamptz at_,
           nullif(review_star_rating::text, '') stars
    from windsor.gmb_reviews
    where review_id is not null and review_create_time::timestamptz > now() - interval '30 days'
    order by review_id $q$
  loop
    continue when exists (select 1 from satisfaction_calls where review_id = r.rid);
    select count(*) into v_cnt
    from satisfaction_calls s join customers c on c.id = s.customer_id
    where coalesce(s.review_asked, false) and not coalesce(s.review_done, false)
      and r.at_ between coalesce(s.updated_at, s.called_at, s.created_at) - interval '1 day' and coalesce(s.updated_at, s.called_at, s.created_at) + interval '21 days'
      and (name_overlap(r.who, c.full_name) >= 2
           or (cardinality(name_tokens(r.who)) = 1 and name_tokens(r.who) <@ name_tokens(c.full_name)));
    continue when v_cnt <> 1;
    select s.id, s.company_id, s.customer_id, s.responsible_id, c.full_name into v_sc
    from satisfaction_calls s join customers c on c.id = s.customer_id
    where coalesce(s.review_asked, false) and not coalesce(s.review_done, false)
      and r.at_ between coalesce(s.updated_at, s.called_at, s.created_at) - interval '1 day' and coalesce(s.updated_at, s.called_at, s.created_at) + interval '21 days'
      and (name_overlap(r.who, c.full_name) >= 2
           or (cardinality(name_tokens(r.who)) = 1 and name_tokens(r.who) <@ name_tokens(c.full_name)));
    update satisfaction_calls set review_done = true, review_id = r.rid, review_matched_at = now() where id = v_sc.id;
    insert into notifications (company_id, user_id, customer_id, title, body, link, kind)
    values (v_sc.company_id, v_sc.responsible_id, v_sc.customer_id, '⭐ ' || v_sc.full_name || ' Google yorumu yaptı',
            'Yorum otomatik eşleşti' || coalesce(' (' || r.stars || ')', '') || '. Teşekkür mesajı atmayı unutmayın.', '/memnuniyet', 'odeme');
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
revoke execute on function google_review_match() from public, anon, authenticated;

select cron.unschedule('google-review-match') where exists (select 1 from cron.job where jobname = 'google-review-match');
select cron.schedule('google-review-match', '0 8 * * *', 'select public.google_review_match()');
