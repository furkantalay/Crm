-- 0118 expense_access (company_id, user_id) birleşik anahtarı PostgREST'te profiles↔companies için ikinci bir yol (m2m) açtı;
-- profiles→companies gömmesi belirsizleşti, getMe profili okuyamayıp herkesi /cikis'e yolladı (4 Aralık 2026, ~10:42-10:47).
-- DİKKAT: profiles ve companies'e aynı anda FK veren yeni tablolarda bu iki FK'yı birleşik birincil anahtar yapmayın.
alter table expense_access drop constraint expense_access_pkey;
alter table expense_access add column id bigint generated always as identity primary key;
alter table expense_access add constraint expense_access_uniq unique (user_id);
notify pgrst, 'reload schema';
