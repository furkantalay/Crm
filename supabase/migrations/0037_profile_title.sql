-- Ekranda rol yerine görünen statü (ör. "Dijital Bir Adam"). Yetkiyi değiştirmez; yetki role sütunundan gelir.
alter table profiles add column if not exists title text check (title is null or length(title) <= 40);
comment on column profiles.title is 'Ekranda rol yerine görünen statü (ör. Dijital Bir Adam). Yetkiyi değiştirmez.';
