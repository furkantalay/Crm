"use client";

import { useEffect, useRef, useState } from "react";

type Report = { id: number; period_start: string; period_end: string; report: string; created_at: string };
type Msg = { role: "user" | "assistant"; content: string; created_at?: string };
type View = { name: string; account: string | null; currency: string | null; reports: Report[]; messages: Msg[] };

const FN = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/ad-coach`;
async function call(body: Record<string, unknown>) {
  const r = await fetch(FN, {
    method: "POST",
    headers: { "content-type": "application/json", apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, Authorization: `Bearer ${process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!}` },
    body: JSON.stringify(body),
  });
  const b = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(b.error ?? "Bir sorun oluştu");
  return b;
}
const d = (v: string) => new Date(v).toLocaleDateString("tr-TR", { day: "numeric", month: "long" });

export default function CoachView({ t }: { t: string }) {
  const [v, setV] = useState<View | null>(null);
  const [err, setErr] = useState("");
  const [sel, setSel] = useState(0);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const end = useRef<HTMLDivElement>(null);

  const load = () => call({ action: "view", t }).then(setV).catch((e) => setErr(e.message));
  useEffect(() => { load(); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t]);
  useEffect(() => { end.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }); }, [v?.messages.length]);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = q.trim(); if (!text || busy || !v) return;
    setBusy(true); setErr(""); setQ("");
    setV({ ...v, messages: [...v.messages, { role: "user", content: text }] });
    try {
      const { answer } = await call({ action: "ask", t, q: text });
      setV((x) => (x ? { ...x, messages: [...x.messages, { role: "assistant", content: answer }] } : x));
    } catch (e2) { setErr((e2 as Error).message); }
    setBusy(false);
  };
  const refresh = async () => {
    setRefreshing(true); setErr("");
    try { await call({ action: "refresh", t }); await load(); setSel(0); } catch (e2) { setErr((e2 as Error).message); }
    setRefreshing(false);
  };

  if (err && !v) return <main className="mx-auto max-w-2xl p-6 text-center text-slate-600">{err}</main>;
  if (!v) return <main className="mx-auto max-w-2xl p-6 text-center text-slate-500">Yükleniyor…</main>;
  const rep = v.reports[sel];

  return (
    <main className="mx-auto max-w-2xl space-y-4 p-4 pb-10">
      <header className="rounded-2xl bg-slate-900 p-5 text-white">
        <div className="text-xs uppercase tracking-wide text-slate-300">Dijital Bir Adam</div>
        <h1 className="text-2xl font-bold">🎯 Yapay Zekâ Reklam Koçu</h1>
        <p className="mt-1 text-sm text-slate-300">Merhaba {v.name.split(" ")[0]}! {v.account ? <>“{v.account}” reklam hesabınızı</> : "Reklam hesabınızı"} Furkan Talay&apos;ın bakış açısıyla inceliyorum.
          Hesabınızda hiçbir şeyi değiştirmem; yalnız okur, yorumlar ve ne yapmanız gerektiğini söylerim.</p>
      </header>

      <section className="rounded-2xl bg-white p-5 shadow-sm">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">📈 Haftalık rapor</h2>
          <div className="flex items-center gap-2">
            {v.reports.length > 1 && (
              <select value={sel} onChange={(e) => setSel(Number(e.target.value))} className="rounded-lg border px-2 py-1 text-sm">
                {v.reports.map((r, i) => <option key={r.id} value={i}>{d(r.period_start)} – {d(r.period_end)}</option>)}
              </select>
            )}
            <button onClick={refresh} disabled={refreshing} className="rounded-lg border px-3 py-1 text-sm hover:bg-slate-50">{refreshing ? "Hazırlanıyor… (1 dk)" : "🔄 Güncel rapor"}</button>
          </div>
        </div>
        {rep ? (
          <>
            <div className="mb-2 text-xs text-slate-500">{d(rep.period_start)} – {d(rep.period_end)} dönemi</div>
            <div className="whitespace-pre-wrap text-[15px] leading-relaxed text-slate-800">{rep.report}</div>
          </>
        ) : <p className="text-sm text-slate-500">Henüz rapor yok. İlk rapor hazırlanınca burada görünecek; dilerseniz “Güncel rapor”a basın.</p>}
      </section>

      <section className="rounded-2xl bg-white p-5 shadow-sm">
        <h2 className="mb-2 text-lg font-semibold">💬 Koça sorun</h2>
        <div className="max-h-[60vh] space-y-2 overflow-y-auto">
          {!v.messages.length && <p className="text-sm text-slate-500">Örnek: “Mesaj maliyetim neden yükseldi?”, “Hangi reklamı kapatmalıyım?”, “Bütçemi artırayım mı?”</p>}
          {v.messages.map((m, i) => (
            <div key={i} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
              <div className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-3 py-2 text-sm ${m.role === "user" ? "bg-blue-600 text-white" : "bg-slate-100 text-slate-800"}`}>{m.content}</div>
            </div>
          ))}
          {busy && <div className="text-sm text-slate-500">Hesabınıza bakıyorum…</div>}
          <div ref={end} />
        </div>
        <form onSubmit={send} className="mt-3 flex gap-2">
          <textarea value={q} onChange={(e) => setQ(e.target.value)} rows={2} maxLength={1500} placeholder="Sorunuzu yazın…"
                    onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(e); } }}
                    className="flex-1 resize-none rounded-lg border px-3 py-2 text-sm" />
          <button disabled={busy || !q.trim()} className="rounded-lg bg-slate-900 px-4 text-sm font-medium text-white disabled:opacity-50">Gönder</button>
        </form>
        {err && <p className="mt-2 text-sm text-red-700">{err}</p>}
      </section>
      <p className="text-center text-xs text-slate-400">Bu koç bir yapay zekâdır; önerileri kontrol ederek uygulayın. Sonuç garantisi verilmez.</p>
    </main>
  );
}
