-- Okundu bilgisi: üyelerin last_read_at değişimi anlık yayınlansın (RLS: yalnız odayı görebilenler alır)
alter publication supabase_realtime add table public.chat_members;
