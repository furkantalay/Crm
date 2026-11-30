-- Satış düzenleme: yalnız admin ve yönetici (satışçı kendi satışının tutarını değiştiremez).
-- Her değişiklik müşteri geçmişine yazılır; yönetici düzenlerse patrona bildirim gider.
-- (Canlıya uygulandı: sales_update politikası + sale_edit_log tetikleyicisi; içerik Supabase'deki tanımla aynı.)
drop policy if exists sales_update on sales;
create policy sales_update on sales for update to authenticated
  using (company_id = (select current_company_id()) and (select current_user_role()) in ('admin','yonetici'))
  with check (company_id = (select current_company_id()) and (select current_user_role()) in ('admin','yonetici'));
