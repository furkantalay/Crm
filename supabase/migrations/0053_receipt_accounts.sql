-- Havale hesapları: dekont yüklenirken paranın geldiği hesap seçilir (Dijital Bir Adam / Talay Dijital Eğitim).
-- receipt_context seçilen hesabın ayırt edici kelimesini döndürür; receipt_check_save IBAN son 4 haneyi karşılaştırır.
-- (Canlıya apply_migration ile uygulandı; tam metin Supabase migration geçmişinde: 0053_receipt_accounts.)
alter table payment_receipts add column if not exists account_key text;
