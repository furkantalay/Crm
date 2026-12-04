"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";

export type Msg = { id: number; user_id: string; body: string; customer_id: number | null; created_at: string; image_path?: string | null; deleted_at?: string | null };

const PHOTO = "📷 Fotoğraf";

// Fotoğrafı tarayıcıda küçült (en uzun kenar 1600 px, JPEG) — hızlı yüklensin, depoyu doldurmasın
async function shrink(file: File): Promise<Blob> {
  if (file.type === "image/gif") return file;
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise<Blob>((res) => c.toBlob((b) => res(b ?? file), "image/jpeg", 0.82));
  } catch { return file; }
}

const time = (v: string) => {
  const d = new Date(v);
  const sameDay = d.toDateString() === new Date().toDateString();
  return new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", ...(sameDay ? {} : { day: "2-digit", month: "2-digit" }), hour: "2-digit", minute: "2-digit" }).format(d);
};

export default function ChatRoom({ roomId, companyId, meId, canWrite, initial, names, customers, kind, canDelete = false }: {
  roomId: number; companyId: string; meId: string; canWrite: boolean; initial: Msg[]; canDelete?: boolean;
  names: Record<string, string>; customers: Record<number, string>; kind: string;
}) {
  const [msgs, setMsgs] = useState<Msg[]>(initial);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const supabase = useRef(createClient()).current;
  // Diğer üyelerin en son okuduğu an (okundu bilgisi)
  const [reads, setReads] = useState<Record<string, string>>({});
  const loadReads = async () => {
    const { data } = await supabase.from("chat_members").select("user_id, last_read_at").eq("room_id", roomId).neq("user_id", meId);
    setReads(Object.fromEntries((data ?? []).map((r) => [r.user_id as string, r.last_read_at as string])));
  };

  // Fotoğraflar özel depoda; görmek için kısa süreli imzalı bağlantı
  const [urls, setUrls] = useState<Record<string, string>>({});
  useEffect(() => {
    const need = msgs.map((m) => m.image_path).filter((p): p is string => !!p && !urls[p]);
    if (!need.length) return;
    supabase.storage.from("chat").createSignedUrls(need, 60 * 60 * 6).then(({ data }) => {
      if (data) setUrls((u) => ({ ...u, ...Object.fromEntries(data.filter((d) => d.signedUrl && d.path).map((d) => [d.path!, d.signedUrl as string])) }));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [msgs]);
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const pick = (f: File | null | undefined) => {
    if (!f) return;
    if (!f.type.startsWith("image/")) { setErr("Yalnız fotoğraf gönderilebilir."); return; }
    if (f.size > 25 * 1024 * 1024) { setErr("Fotoğraf çok büyük (en fazla 25 MB)."); return; }
    setErr(null); setPending(f); setPreview(URL.createObjectURL(f));
  };
  const clearPick = () => { setPending(null); if (preview) URL.revokeObjectURL(preview); setPreview(null); if (fileRef.current) fileRef.current.value = ""; };

  const remove = async (m: Msg) => {
    if (!confirmDel(m)) return;
    const { data: path, error } = await supabase.rpc("chat_delete_message", { p_id: m.id });
    if (error) { setErr("Silinemedi: " + error.message); return; }
    if (path) await supabase.storage.from("chat").remove([path as string]);
    setMsgs((list) => list.map((x) => (x.id === m.id ? { ...x, body: "🚫 Bu mesaj silindi", image_path: null, customer_id: null, deleted_at: new Date().toISOString() } : x)));
  };
  const [askDel, setAskDel] = useState<number | null>(null);
  const confirmDel = (m: Msg) => { if (askDel === m.id) { setAskDel(null); return true; } setAskDel(m.id); setTimeout(() => setAskDel((v) => (v === m.id ? null : v)), 4000); return false; };

  const add = (m: Msg) => setMsgs((list) => (list.some((x) => x.id === m.id) ? list : [...list, m]));
  const markRead = () => { supabase.from("chat_members").update({ last_read_at: new Date().toISOString() }).eq("room_id", roomId).eq("user_id", meId).then(() => undefined); };

  useEffect(() => { setMsgs(initial); }, [initial]);
  // yalnız mesaj kutusunu kaydır; sayfanın kendisi zıplamasın (mobil)
  useEffect(() => { const el = bottom.current?.parentElement; if (el) el.scrollTop = el.scrollHeight; }, [msgs.length]);

  useEffect(() => {
    markRead();
    loadReads();
    let live = false;
    const ch = supabase.channel(`room-${roomId}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "chat_messages", filter: `room_id=eq.${roomId}` },
        (p) => { add(p.new as Msg); if (document.visibilityState === "visible") markRead(); })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "chat_messages", filter: `room_id=eq.${roomId}` },
        (p) => { const u = p.new as Msg; setMsgs((list) => list.map((x) => (x.id === u.id ? { ...x, ...u } : x))); })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "chat_members", filter: `room_id=eq.${roomId}` },
        (p) => { const r = p.new as { user_id: string; last_read_at: string }; if (r.user_id !== meId) setReads((x) => ({ ...x, [r.user_id]: r.last_read_at })); })
      .subscribe((status) => { live = status === "SUBSCRIBED"; });
    // Anlık bağlantı kurulamazsa 8 sn'de bir yokla
    const poll = setInterval(async () => {
      if (live) return;
      loadReads();
      const last = msgs[msgs.length - 1]?.created_at ?? "1970-01-01";
      const { data } = await supabase.from("chat_messages").select("id, user_id, body, customer_id, created_at, image_path, deleted_at")
        .eq("room_id", roomId).gt("created_at", last).order("created_at");
      (data ?? []).forEach((m) => add(m as Msg));
    }, 8000);
    return () => { clearInterval(poll); supabase.removeChannel(ch); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId]);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    const caption = text.trim();
    if ((!caption && !pending) || sending) return;
    setSending(true); setErr(null);
    let image_path: string | null = null;
    if (pending) {
      const blob = await shrink(pending);
      const ext = blob.type === "image/gif" ? "gif" : blob.type === "image/png" ? "png" : "jpg";
      image_path = `${roomId}/${crypto.randomUUID()}.${ext}`;
      const up = await supabase.storage.from("chat").upload(image_path, blob, { contentType: blob.type || "image/jpeg" });
      if (up.error) { setSending(false); setErr("Fotoğraf yüklenemedi: " + up.error.message); return; }
    }
    const { data, error } = await supabase.from("chat_messages")
      .insert({ room_id: roomId, company_id: companyId, user_id: meId, body: caption || PHOTO, image_path })
      .select("id, user_id, body, customer_id, created_at, image_path, deleted_at").single();
    setSending(false);
    if (error) { setErr("Gönderilemedi: " + error.message); return; }
    setText(""); clearPick(); if (data) add(data as Msg);
  };

  return (
    <div className="flex h-[calc(100dvh-11rem)] flex-col lg:h-[70vh]">
      <div className="flex-1 space-y-2 overflow-y-auto overscroll-contain p-4">
        {!msgs.length && <p className="py-10 text-center text-sm text-slate-500">Henüz mesaj yok. İlk mesajı yazın.</p>}
        {msgs.map((m, i) => {
          const mine = m.user_id === meId;
          const showName = !mine && kind !== "dm" && msgs[i - 1]?.user_id !== m.user_id;
          return (
            <div key={m.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
              <div className={`group relative max-w-[80%] rounded-2xl px-3 py-2 text-sm shadow-sm ${m.deleted_at ? (mine ? "bg-blue-300 italic text-white" : "bg-slate-100 italic text-slate-500") : mine ? "bg-blue-600 text-white" : "bg-white"}`}>
                {mine && canDelete && !m.deleted_at && (
                  <button type="button" onClick={() => remove(m)}
                          className={`absolute -left-2 -top-2 rounded-full border px-1.5 text-[11px] shadow-sm ${askDel === m.id ? "border-red-600 bg-red-600 text-white opacity-100" : "border-slate-200 bg-white text-slate-500 opacity-60 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100"}`}
                          title="Mesajı sil">{askDel === m.id ? "Silinsin mi? ✓" : "🗑"}</button>
                )}
                {showName && <div className="mb-0.5 text-xs font-semibold text-blue-700">{names[m.user_id] ?? "?"}</div>}
                {m.image_path && (
                  urls[m.image_path]
                    ? <a href={urls[m.image_path]} target="_blank" rel="noreferrer" className="mb-1 block">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={urls[m.image_path]} alt="Fotoğraf" className="max-h-72 w-auto max-w-full rounded-lg object-contain" loading="lazy" />
                      </a>
                    : <div className={`mb-1 flex h-32 w-48 items-center justify-center rounded-lg text-xs ${mine ? "bg-white/20" : "bg-slate-100 text-slate-500"}`}>📷 yükleniyor…</div>
                )}
                {!(m.image_path && m.body === PHOTO) && <div className="whitespace-pre-wrap break-words">{m.body}</div>}
                {m.customer_id && (
                  <Link href={`/datalar/${m.customer_id}`} className={`mt-1 block rounded-lg px-2 py-1 text-xs font-medium ${mine ? "bg-white/20 text-white" : "bg-slate-100 text-blue-700"}`}>
                    📎 {customers[m.customer_id] ?? `Data #${m.customer_id}`} →
                  </Link>
                )}
                <div className={`mt-0.5 text-right text-[10px] ${mine ? "text-blue-100" : "text-slate-400"}`}>
                  {time(m.created_at)}
                  {mine && (() => {
                    const others = Object.keys(reads);
                    const readers = others.filter((u) => new Date(reads[u]).getTime() >= new Date(m.created_at).getTime());
                    if (!others.length) return null;
                    if (kind === "dm") return readers.length
                      ? <span className="ml-1 font-semibold text-emerald-200" title={`Okundu ${time(reads[readers[0]])}`}>✓✓ Okundu</span>
                      : <span className="ml-1" title="Gönderildi, henüz okunmadı">✓</span>;
                    return <span className="ml-1" title={readers.length ? "Okuyanlar: " + readers.map((u) => names[u] ?? "?").join(", ") : "Henüz kimse okumadı"}>
                      {readers.length === others.length ? <b className="text-emerald-200">✓✓ Herkes okudu</b> : `✓✓ ${readers.length}/${others.length} okudu`}</span>;
                  })()}
                </div>
              </div>
            </div>
          );
        })}
        <div ref={bottom} />
      </div>
      {canWrite ? (
        <form onSubmit={send} className="border-t border-slate-200 bg-white p-3">
          {preview && (
            <div className="mb-2 flex items-start gap-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={preview} alt="Seçilen fotoğraf" className="h-20 w-auto rounded-lg border object-cover" />
              <button type="button" onClick={clearPick} className="text-xs text-red-700 underline">Kaldır</button>
            </div>
          )}
          <div className="flex gap-2">
            <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
            <button type="button" onClick={() => fileRef.current?.click()} title="Fotoğraf gönder" aria-label="Fotoğraf gönder"
                    className="rounded-lg border border-slate-300 px-3 text-lg hover:bg-slate-50" disabled={sending}>📷</button>
            <textarea value={text} onChange={(e) => setText(e.target.value)} rows={Math.min(Math.max(text.split("\n").length, 1), 6)}
                      placeholder={pending ? "Açıklama ekleyin (isteğe bağlı)…" : "Mesaj yazın…"} enterKeyHint="enter"
                      // Enter / "Geç" alt satıra geçer; göndermek için Gönder butonu (bilgisayarda Ctrl/Cmd+Enter)
                      onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(e); } }}
                      onPaste={(e) => { const f = Array.from(e.clipboardData.files).find((x) => x.type.startsWith("image/")); if (f) { e.preventDefault(); pick(f); } }}
                      className="input flex-1 resize-none" maxLength={4000} />
            <button className="btn" disabled={sending || (!text.trim() && !pending)}>{sending ? "Gönderiliyor…" : "Gönder"}</button>
          </div>
        </form>
      ) : <p className="border-t border-slate-200 bg-slate-50 p-3 text-center text-xs text-slate-500">Bu kanala yalnız admin ve yöneticiler yazabilir.</p>}
      {err && <p className="px-3 pb-2 text-xs text-red-700">{err}</p>}
    </div>
  );
}
