"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";

export type Msg = { id: number; user_id: string; body: string; customer_id: number | null; image_path: string | null; created_at: string };

const COLS = "id, user_id, body, customer_id, image_path, created_at";

/** Büyük fotoğrafları gönderimden önce küçültür (en uzun kenar 1600 px, JPEG). GIF olduğu gibi kalır. */
async function shrink(file: File): Promise<{ blob: Blob; ext: string; type: string }> {
  if (file.type === "image/gif") return { blob: file, ext: "gif", type: file.type };
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    if (scale === 1 && file.size < 1_500_000 && ["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      return { blob: file, ext: file.type.split("/")[1].replace("jpeg", "jpg"), type: file.type };
    }
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
    c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.85));
    if (blob) return { blob, ext: "jpg", type: "image/jpeg" };
  } catch { /* tarayıcı çözemediyse (ör. HEIC) aşağıda olduğu gibi denenir */ }
  return { blob: file, ext: (file.name.split(".").pop() || "jpg").toLowerCase(), type: file.type || "image/jpeg" };
}

const time = (v: string) => {
  const d = new Date(v);
  const sameDay = d.toDateString() === new Date().toDateString();
  return new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", ...(sameDay ? {} : { day: "2-digit", month: "2-digit" }), hour: "2-digit", minute: "2-digit" }).format(d);
};

export default function ChatRoom({ roomId, companyId, meId, canWrite, initial, names, customers, kind }: {
  roomId: number; companyId: string; meId: string; canWrite: boolean; initial: Msg[];
  names: Record<string, string>; customers: Record<number, string>; kind: string;
}) {
  const [msgs, setMsgs] = useState<Msg[]>(initial);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const fileInput = useRef<HTMLInputElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const supabase = useRef(createClient()).current;
  // Diğer üyelerin en son okuduğu an (okundu bilgisi)
  const [reads, setReads] = useState<Record<string, string>>({});
  const loadReads = async () => {
    const { data } = await supabase.from("chat_members").select("user_id, last_read_at").eq("room_id", roomId).neq("user_id", meId);
    setReads(Object.fromEntries((data ?? []).map((r) => [r.user_id as string, r.last_read_at as string])));
  };

  const add = (m: Msg) => setMsgs((list) => (list.some((x) => x.id === m.id) ? list : [...list, m]));
  const markRead = () => { supabase.from("chat_members").update({ last_read_at: new Date().toISOString() }).eq("room_id", roomId).eq("user_id", meId).then(() => undefined); };

  useEffect(() => { setMsgs(initial); }, [initial]);
  // Görseller gizli kovada: görünür mesajlar için 1 saatlik imzalı bağlantı al
  useEffect(() => {
    const need = [...new Set(msgs.map((m) => m.image_path).filter((p): p is string => !!p && !urls[p]))];
    if (!need.length) return;
    supabase.storage.from("chat").createSignedUrls(need, 3600).then(({ data }) => {
      const fresh = Object.fromEntries((data ?? []).filter((d) => d.signedUrl && d.path).map((d) => [d.path as string, d.signedUrl as string]));
      if (Object.keys(fresh).length) setUrls((u) => ({ ...u, ...fresh }));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [msgs]);
  const pick = (f: File | null | undefined) => {
    if (!f) return;
    if (!f.type.startsWith("image/")) { setErr("Yalnız görsel gönderilebilir."); return; }
    if (f.size > 25_000_000) { setErr("Görsel çok büyük (en fazla 25 MB)."); return; }
    setErr(null); setFile(f);
    setPreview((old) => { if (old) URL.revokeObjectURL(old); return URL.createObjectURL(f); });
  };
  const clearFile = () => {
    setFile(null);
    setPreview((old) => { if (old) URL.revokeObjectURL(old); return null; });
    if (fileInput.current) fileInput.current.value = "";
  };
  // yalnız mesaj kutusunu kaydır; sayfanın kendisi zıplamasın (mobil)
  useEffect(() => { const el = bottom.current?.parentElement; if (el) el.scrollTop = el.scrollHeight; }, [msgs.length]);

  useEffect(() => {
    markRead();
    loadReads();
    let live = false;
    const ch = supabase.channel(`room-${roomId}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "chat_messages", filter: `room_id=eq.${roomId}` },
        (p) => { add(p.new as Msg); if (document.visibilityState === "visible") markRead(); })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "chat_members", filter: `room_id=eq.${roomId}` },
        (p) => { const r = p.new as { user_id: string; last_read_at: string }; if (r.user_id !== meId) setReads((x) => ({ ...x, [r.user_id]: r.last_read_at })); })
      .subscribe((status) => { live = status === "SUBSCRIBED"; });
    // Anlık bağlantı kurulamazsa 8 sn'de bir yokla
    const poll = setInterval(async () => {
      if (live) return;
      loadReads();
      const last = msgs[msgs.length - 1]?.created_at ?? "1970-01-01";
      const { data } = await supabase.from("chat_messages").select(COLS)
        .eq("room_id", roomId).gt("created_at", last).order("created_at");
      (data ?? []).forEach((m) => add(m as Msg));
    }, 8000);
    return () => { clearInterval(poll); supabase.removeChannel(ch); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId]);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    const body = text.trim();
    if ((!body && !file) || sending) return;
    setSending(true); setErr(null);
    let image_path: string | null = null;
    if (file) {
      const img = await shrink(file);
      const path = `${companyId}/${roomId}/${crypto.randomUUID()}.${img.ext}`;
      const up = await supabase.storage.from("chat").upload(path, img.blob, { contentType: img.type, upsert: false });
      if (up.error) { setSending(false); setErr("Görsel yüklenemedi: " + up.error.message); return; }
      image_path = path;
    }
    const { data, error } = await supabase.from("chat_messages").insert({ room_id: roomId, company_id: companyId, user_id: meId, body, image_path })
      .select(COLS).single();
    setSending(false);
    if (error) { setErr("Gönderilemedi: " + error.message); return; }
    setText(""); clearFile(); if (data) add(data as Msg);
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
              <div className={`max-w-[80%] rounded-2xl px-3 py-2 text-sm shadow-sm ${mine ? "bg-blue-600 text-white" : "bg-white"}`}>
                {showName && <div className="mb-0.5 text-xs font-semibold text-blue-700">{names[m.user_id] ?? "?"}</div>}
                {m.image_path && (urls[m.image_path]
                  ? <a href={urls[m.image_path]} target="_blank" rel="noreferrer" className="mb-1 block">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={urls[m.image_path]} alt="Gönderilen görsel" loading="lazy" className="max-h-72 max-w-full rounded-lg object-contain" />
                    </a>
                  : <div className={`mb-1 flex h-40 w-56 max-w-full items-center justify-center rounded-lg text-xs ${mine ? "bg-white/20" : "bg-slate-100 text-slate-500"}`}>📷 Görsel yükleniyor…</div>)}
                {m.body && <div className="whitespace-pre-wrap break-words">{m.body}</div>}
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
            <div className="relative mb-2 inline-block">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={preview} alt="Gönderilecek görsel" className="max-h-32 rounded-lg border border-slate-200 object-contain" />
              <button type="button" onClick={clearFile} title="Görseli kaldır"
                      className="absolute -right-2 -top-2 h-6 w-6 rounded-full bg-slate-800 text-xs text-white shadow">✕</button>
            </div>
          )}
          <div className="flex gap-2">
            <input ref={fileInput} type="file" accept="image/*" className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
            <button type="button" onClick={() => fileInput.current?.click()} disabled={sending} title="Görsel ekle"
                    className="rounded-lg border border-slate-300 px-3 text-lg hover:bg-slate-50">📷</button>
            <textarea value={text} onChange={(e) => setText(e.target.value)} rows={1} placeholder={file ? "Açıklama ekleyin (isteğe bağlı)…" : "Mesaj yazın…"}
                      onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(e); } }}
                      onPaste={(e) => { const f = [...e.clipboardData.items].find((i) => i.type.startsWith("image/"))?.getAsFile(); if (f) { e.preventDefault(); pick(f); } }}
                      className="input flex-1 resize-none" maxLength={4000} />
            <button className="btn" disabled={sending || (!text.trim() && !file)}>{sending && file ? "Yükleniyor…" : "Gönder"}</button>
          </div>
        </form>
      ) : <p className="border-t border-slate-200 bg-slate-50 p-3 text-center text-xs text-slate-500">Bu kanala yalnız admin ve yöneticiler yazabilir.</p>}
      {err && <p className="px-3 pb-2 text-xs text-red-700">{err}</p>}
    </div>
  );
}
