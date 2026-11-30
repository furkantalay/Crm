-- Satışı girilmemiş iyzico ödemeleri için uyarı (yönetici + patron); iyzico kontrolü 15 dakikada bir.
-- Canlıya uygulandı: iyzico_transactions.alerted_at, iyzico_unmatched_alert(), cron 'iyzico-unmatched-alert' (6,21,36,51),
-- iyzico-sync-hourly takvimi '2,17,32,47 * * * *' olarak değiştirildi.
alter table iyzico_transactions add column if not exists alerted_at timestamptz;
