"use client";
import { useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";

type Src = { kind: string; title: string; heading: string; url: string | null };
type Msg = { role: "user" | "assistant"; content: string; id?: number | null; sources?: Src[]; rating?: number; fb?: string };

export default function TwinChat() {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const end = useRef<HTMLDivElement>(null);

  async function ask() {
    const question = q.trim();
    if (!question || busy) return;
    setErr(""); setBusy(true); setQ("");
    const history = msgs.map(({ role, content }) => ({ role, content }));
    setMsgs((m) => [...m, { role: "user", content: question }]);
    const { data, error } = await createClient().functions.invoke("twin", { body: { question, history } });
    setBusy(false);
    if (error || data?.error) { setErr(data?.error ?? "Cevap alınamadı, tekrar dene."); return; }
    setMsgs((m) => [...m, { role: "assistant", content: data.answer, id: data.id, sources: data.sources }]);
    setTimeout(() => end.current?.scrollIntoView({ behavior: "smooth" }), 50);
  }

  const [speaking, setSpeaking] = useState<number | null>(null);
  // iPhone/Safari: ses yalnız dokunuşun içinde başlatılabilir. Tek bir <audio> öğesini dokunuş anında "kilidini açıp"
  // ses hazır olunca onu çalıyoruz; yine engellenirse "▶ Oynat" düğmesi çıkar. Üretilen ses mesaj başına saklanır (tekrar ücret yok).
  const player = useRef<HTMLAudioElement | null>(null);
  const audioCache = useRef<Map<number, string>>(new Map());
  const [ready, setReady] = useState<number | null>(null);
  const SILENT = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";

  function getPlayer() {
    if (!player.current) { player.current = new Audio(); player.current.setAttribute("playsinline", ""); }
    return player.current;
  }
  async function playUrl(i: number, url: string) {
    const a = getPlayer();
    a.src = url;
    try { await a.play(); setReady(null); }
    catch { setReady(i); } // tarayıcı engelledi: kullanıcı "▶ Oynat"a dokununca çalar
  }

  async function speak(i: number) {
    setErr("");
    const a = getPlayer();
    const cached = audioCache.current.get(i);
    if (cached) { await playUrl(i, cached); return; }
    a.src = SILENT; a.play().catch(() => {}); // dokunuş anında kilidi aç
    setSpeaking(i);
    try {
      const sb = createClient();
      const { data: { session } } = await sb.auth.getSession();
      const r = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/twin`, {
        method: "POST",
        headers: { "content-type": "application/json", apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, Authorization: `Bearer ${session?.access_token ?? ""}` },
        body: JSON.stringify({ action: "speak", text: msgs[i].content }),
      });
      if (!r.ok || !(r.headers.get("content-type") ?? "").includes("audio")) {
        const b = await r.json().catch(() => null);
        setErr(b?.error ?? `Ses üretilemedi (${r.status}).`); return;
      }
      const url = URL.createObjectURL(await r.blob());
      audioCache.current.set(i, url);
      await playUrl(i, url);
    } catch (e) {
      setErr("Ses alınamadı: " + String(e).slice(0, 120));
    } finally {
      setSpeaking(null);
    }
  }

  async function rate(i: number, rating: number, fb?: string) {
    const m = msgs[i];
    if (!m.id) return;
    setMsgs((all) => all.map((x, j) => (j === i ? { ...x, rating, fb } : x)));
    await createClient().functions.invoke("twin", { body: { action: "rate", id: m.id, rating, feedback: fb ?? null } });
  }

  return (
    <div className="card space-y-4">
      {msgs.length === 0 && (
        <div className="flex flex-wrap gap-2 text-sm">
          {["Takipçi satın almak hesabıma zarar verir mi?", "Reklama ne kadar bütçeyle başlamalıyım?", "Ajansla mı çalışayım, reklamı kendim mi yöneteyim?", "Sen kimsin?"].map((x) => (
            <button key={x} type="button" className="rounded-full border px-3 py-1 hover:bg-slate-50" onClick={() => setQ(x)}>{x}</button>
          ))}
        </div>
      )}
      {msgs.map((m, i) => (
        <div key={i} className={m.role === "user" ? "ml-10 rounded-lg bg-blue-50 p-3" : "mr-6 rounded-lg bg-slate-50 p-3"}>
          <div className="mb-1 text-xs font-semibold text-slate-500">{m.role === "user" ? "Soru" : "🧠 İkiz"}</div>
          <div className="whitespace-pre-wrap text-sm leading-relaxed">{m.content}</div>
          {m.role === "assistant" && (
            <div className="mt-2 space-y-2 text-xs text-slate-500">
              <button type="button" className="rounded border px-2 py-0.5 hover:bg-white" disabled={speaking !== null} onClick={() => speak(i)}>{speaking === i ? "🔊 Hazırlanıyor…" : "🔊 Sesli dinle"}</button>
              {ready === i && (
                <button type="button" className="ml-2 rounded bg-slate-900 px-2 py-0.5 text-white" onClick={() => { const u = audioCache.current.get(i); if (u) playUrl(i, u); }}>▶ Oynat</button>
              )}
              {!!m.sources?.length && (
                <details><summary className="cursor-pointer">Dayandığı kaynaklar ({m.sources.length})</summary>
                  <ul className="mt-1 list-disc pl-5">{m.sources.map((s, k) => <li key={k}>{s.url ? <a className="underline" href={s.url} target="_blank" rel="noreferrer">{s.title}</a> : s.title}{s.heading ? ` — ${s.heading}` : ""}</li>)}</ul>
                </details>
              )}
              {m.id ? (
                m.rating ? <span>{m.rating > 0 ? "👍 Kaydedildi" : `👎 Kaydedildi${m.fb ? " · notun alındı" : ""}`}</span> : (
                  <div className="flex flex-wrap items-center gap-2">
                    <button type="button" className="rounded border px-2 py-0.5 hover:bg-white" onClick={() => rate(i, 1)}>👍 Ben de böyle derdim</button>
                    <form className="flex flex-1 gap-1" onSubmit={(e) => { e.preventDefault(); const v = String(new FormData(e.currentTarget).get("fb") ?? ""); rate(i, -1, v); }}>
                      <input name="fb" className="flex-1 rounded border px-2 py-0.5" placeholder="👎 Ben olsam şöyle derdim… (isteğe bağlı)" />
                      <button className="rounded border px-2 py-0.5 hover:bg-white">👎 Gönder</button>
                    </form>
                  </div>
                )
              ) : null}
            </div>
          )}
        </div>
      ))}
      {busy && <div className="text-sm text-slate-500">🧠 İkiz düşünüyor…</div>}
      {err && <div className="text-sm text-red-600">{err}</div>}
      <div ref={end} />
      <form className="flex gap-2" data-focus onSubmit={(e) => { e.preventDefault(); ask(); }}>
        <textarea value={q} onChange={(e) => setQ(e.target.value)} rows={2} className="flex-1 rounded border p-2 text-sm" placeholder="Takipçilerinin sorabileceği bir soru yaz…"
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); ask(); } }} />
        <button className="btn" disabled={busy || !q.trim()}>Sor</button>
      </form>
      <p className="text-xs text-slate-400">Bu bir yapay zekâ ikizidir; cevaplar Furkan&apos;ın kitabı ve içeriklerinden üretilir, hata yapabilir.</p>
    </div>
  );
}
