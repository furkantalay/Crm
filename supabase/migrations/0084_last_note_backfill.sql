-- Datalar listesindeki "son not": sistem/yönlendirme notları (havuzdan atandı, tekrar başvuru vb.) son notu ezmez;
-- boş/yönlendirme notu olanlar kişinin kendi gerçek notu > eski tablo notu > aynı numaranın önceki kaydındaki satışçı notu ile dolduruldu.
-- Canlıda uygulandı: is_routing_note(text), touch_customer_on_interaction() güncellemesi ve iki backfill (0084 + 0084b).
create or replace function public.is_routing_note(p text) returns boolean language sql immutable as $$
  select coalesce(p, '') ~* '^(Havuzdan .* atandı|Tekrar başvuru|Excel arşivinden|Daha önce görüştüğü için|Zeynep izinde|Satış düzenlendi|Web sitesinden satın aldı)';
$$;
