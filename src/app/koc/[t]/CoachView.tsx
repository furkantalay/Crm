"use client";

import { useEffect, useRef, useState } from "react";

type Res = Record<string, { adet: number; maliyet: number | null }>;
type Tot = { harcama: number | null; erisim: number; gosterim: number; siklik: number | null; ctr: number | null; tbm: number | null; bgbm: number | null; sonuclar: Res } | null;
type Camp = { ad: string; harcama: number | null; sonuclar: Res; siklik: number | null };
type Report = { id: number; period_start: string; period_end: string; report: string; created_at: string; metrics?: { para_birimi?: string; bu?: Tot; gecen?: Tot; kampanyalar?: Camp[] } };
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
const LABEL: Record<string, string> = { satin_alma: "Satın alma", form_lead: "Form (potansiyel müşteri)", mesaj: "Mesaj", kayit: "Kayıt", sayfa_goruntuleme: "Sayfa görüntüleme", baglanti_tiklama: "Bağlantı tıklaması" };
const ORDER = ["satin_alma", "form_lead", "mesaj", "kayit", "sayfa_goruntuleme", "baglanti_tiklama"];
// Ana sonuç: anlamlı sayıda olan en değerli sonuç (birkaç satın alma tek başına ana sonuç sayılmaz)
function mainKey(t: Tot): string | null {
  const s = t?.sonuclar ?? {};
  if ((s.satin_alma?.adet ?? 0) >= 10) return "satin_alma";
  for (const k of ["form_lead", "mesaj", "kayit", "satin_alma", "sayfa_goruntuleme", "baglanti_tiklama"]) if ((s[k]?.adet ?? 0) > 0) return k;
  return null;
}
function money(v: number | null | undefined, cur = "TRY") {
  if (v == null) return "—";
  return new Intl.NumberFormat("tr-TR", { style: "currency", currency: cur, maximumFractionDigits: v >= 100 ? 0 : 2 }).format(v);
}
const n0 = (v: number | null | undefined) => (v == null ? "—" : new Intl.NumberFormat("tr-TR").format(Math.round(v)));
function delta(now: number | null | undefined, prev: number | null | undefined, goodWhenDown = false) {
  if (now == null || prev == null || !prev) return null;
  const p = ((now - prev) / prev) * 100;
  if (Math.abs(p) < 0.5) return { txt: "değişmedi", cls: "text-slate-500" };
  const up = p > 0;
  const good = goodWhenDown ? !up : up;
  return { txt: `${up ? "▲" : "▼"} %${Math.abs(p).toFixed(0)}`, cls: good ? "text-emerald-600" : "text-rose-600" };
}

// Raporu emoji başlıklarına göre bölümlere ayır
const SECTIONS: { key: string; icon: string; title: string; tone: string }[] = [
  { key: "📊", icon: "📊", title: "Bu hafta kısaca", tone: "border-sky-400 bg-sky-50" },
  { key: "✅", icon: "✅", title: "İyi gidenler", tone: "border-emerald-400 bg-emerald-50" },
  { key: "⚠️", icon: "⚠️", title: "Dikkat edilmesi gerekenler", tone: "border-amber-400 bg-amber-50" },
  { key: "🎯", icon: "🎯", title: "Bu hafta yapmanız gerekenler", tone: "border-violet-400 bg-violet-50" },
];
function splitReport(text: string) {
  const out: { title: string; icon: string; tone: string; body: string }[] = [];
  let cur: (typeof out)[number] | null = null;
  for (const line of text.split("\n")) {
    const sec = SECTIONS.find((s) => line.trim().startsWith(s.key));
    if (sec) { cur = { title: sec.title, icon: sec.icon, tone: sec.tone, body: "" }; out.push(cur); continue; }
    if (!cur) { cur = { title: "", icon: "", tone: "border-slate-300 bg-white", body: "" }; out.push(cur); }
    cur.body += line + "\n";
  }
  return out.map((s) => ({ ...s, body: s.body.replace(/^Sorunuz olursa.*$/m, "").trim() })).filter((s) => s.body);
}

export default function CoachView({ t }: { t: string }) {
  const [v, setV] = useState<View | null>(null);
  const [err, setErr] = useState("");
  const [sel, setSel] = useState(0);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const chatRef = useRef<HTMLElement>(null);

  const load = () => call({ action: "view", t }).then(setV).catch((e) => setErr(e.message));
  useEffect(() => { load(); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t]);
  useEffect(() => { end.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }); }, [v?.messages.length]);

  const send = async (text0?: string) => {
    const text = (text0 ?? q).trim(); if (!text || busy || !v) return;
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

  if (err && !v) return <main className="flex min-h-screen items-center justify-center bg-slate-50 p-6 text-center text-slate-600">{err}</main>;
  if (!v) return <main className="flex min-h-screen items-center justify-center bg-slate-50 text-slate-500">Hesabınız yükleniyor…</main>;
  const rep = v.reports[sel];
  const cur = rep?.metrics?.para_birimi ?? v.currency ?? "TRY";
  const bu = rep?.metrics?.bu ?? null, gecen = rep?.metrics?.gecen ?? null;
  const mk = mainKey(bu);
  const first = v.name.split(" ")[0];
  const kpis = rep ? [
    { label: "Harcama", value: money(bu?.harcama, cur), d: delta(bu?.harcama, gecen?.harcama) , neutral: true },
    { label: mk ? LABEL[mk] : "Sonuç", value: mk ? n0(bu?.sonuclar[mk]?.adet) : "—", d: mk ? delta(bu?.sonuclar[mk]?.adet, gecen?.sonuclar?.[mk]?.adet) : null },
    { label: "Sonuç başı maliyet", value: mk ? money(bu?.sonuclar[mk]?.maliyet, cur) : "—", d: mk ? delta(bu?.sonuclar[mk]?.maliyet, gecen?.sonuclar?.[mk]?.maliyet, true) : null },
    { label: "Ulaşılan kişi", value: n0(bu?.erisim), d: delta(bu?.erisim, gecen?.erisim) },
  ] : [];
  const others = bu ? ORDER.filter((k) => k !== mk && (bu.sonuclar[k]?.adet ?? 0) > 0).slice(0, 4) : [];
  const SUGGEST = ["Hangi reklamım en iyi gidiyor?", "Bütçemi artırayım mı?", "Maliyetim neden yükseldi?", "Hangi kampanyayı kapatmalıyım?"];

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-100 to-white">
      {/* Üst bant */}
      <header className="bg-gradient-to-br from-slate-950 via-slate-900 to-indigo-950 text-white">
        <div className="mx-auto max-w-3xl px-5 pb-16 pt-6">
          <div className="flex items-center justify-between">
            <div className="text-sm font-semibold tracking-wide text-slate-300">DİJİTAL BİR ADAM</div>
            <span className="rounded-full bg-white/10 px-3 py-1 text-[11px] text-slate-200">🔒 Yalnız okuma erişimi</span>
          </div>
          <div className="mt-6 flex items-center gap-4">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-400 to-rose-500 text-xl font-bold shadow-lg">FT</div>
            <div>
              <h1 className="text-2xl font-bold leading-tight sm:text-3xl">Yapay Zekâ Reklam Koçu</h1>
              <p className="text-sm text-slate-300">Furkan Talay&apos;ın bakış açısıyla, her hafta</p>
            </div>
          </div>
          <p className="mt-5 text-[15px] leading-relaxed text-slate-200">
            Merhaba {first}! {v.account ? <>“{v.account}” reklam hesabınızı</> : "Reklam hesabınızı"} her hafta inceliyorum: neyin iyi gittiğini,
            nereye dikkat etmeniz gerektiğini ve bu hafta ne yapmanız gerektiğini söylüyorum. Hesabınızda hiçbir şeyi değiştirmem.
          </p>
        </div>
      </header>

      <main className="mx-auto -mt-10 max-w-3xl space-y-5 px-4 pb-12">
        {/* Dönem + yenile */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-200">
          <div className="text-sm text-slate-600">
            {rep ? <>📅 <b className="text-slate-900">{d(rep.period_start)} – {d(rep.period_end)}</b> <span className="text-slate-400">· önceki 7 günle karşılaştırma</span></> : "Henüz rapor yok"}
          </div>
          <div className="flex items-center gap-2">
            {v.reports.length > 1 && (
              <select value={sel} onChange={(e) => setSel(Number(e.target.value))} className="rounded-lg border border-slate-200 px-2 py-1 text-sm">
                {v.reports.map((r, i) => <option key={r.id} value={i}>{d(r.period_start)} – {d(r.period_end)}</option>)}
              </select>
            )}
            <button onClick={refresh} disabled={refreshing} className="rounded-lg bg-slate-900 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-60">
              {refreshing ? "Hazırlanıyor…" : "🔄 Güncel rapor"}</button>
          </div>
        </div>

        {rep && (
          <>
            {/* Göstergeler */}
            <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {kpis.map((k) => (
                <div key={k.label} className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
                  <div className="text-xs font-medium text-slate-500">{k.label}</div>
                  <div className="mt-1 text-xl font-bold text-slate-900 sm:text-2xl">{k.value}</div>
                  {k.d && <div className={`mt-0.5 text-xs font-semibold ${k.neutral ? "text-slate-500" : k.d.cls}`}>{k.d.txt} <span className="font-normal text-slate-400">geçen hafta</span></div>}
                </div>
              ))}
            </section>
            {!!others.length && (
              <div className="flex flex-wrap gap-2 text-xs">
                {others.map((k) => (
                  <span key={k} className="rounded-full bg-white px-3 py-1 text-slate-600 ring-1 ring-slate-200">
                    {LABEL[k]}: <b className="text-slate-900">{n0(bu!.sonuclar[k].adet)}</b> · {money(bu!.sonuclar[k].maliyet, cur)}/adet
                  </span>
                ))}
              </div>
            )}

            {/* Koçun yorumu */}
            <section className="space-y-3">
              <h2 className="px-1 text-lg font-bold text-slate-900">🧠 Koçun yorumu</h2>
              {splitReport(rep.report).map((s, i) => (
                <div key={i} className={`rounded-2xl border-l-4 p-4 shadow-sm ${s.tone}`}>
                  {s.title && <div className="mb-1.5 font-semibold text-slate-900">{s.icon} {s.title}</div>}
                  <div className="whitespace-pre-wrap text-[15px] leading-relaxed text-slate-800">{s.body}</div>
                </div>
              ))}
            </section>

            {/* Kampanyalar */}
            {!!rep.metrics?.kampanyalar?.length && (
              <section className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
                <h2 className="mb-2 text-lg font-bold text-slate-900">📋 En çok harcayan kampanyalar</h2>
                <div className="divide-y divide-slate-100">
                  {rep.metrics.kampanyalar.map((c, i) => {
                    const k = ORDER.find((x) => (c.sonuclar?.[x]?.adet ?? 0) > 0 && ["form_lead", "mesaj", "satin_alma", "kayit"].includes(x)) ?? ORDER.find((x) => (c.sonuclar?.[x]?.adet ?? 0) > 0);
                    return (
                      <div key={i} className="flex items-center justify-between gap-3 py-2 text-sm">
                        <div className="min-w-0"><div className="truncate font-medium text-slate-800">{c.ad}</div>
                          <div className="text-xs text-slate-500">{k ? `${n0(c.sonuclar[k].adet)} ${LABEL[k].toLowerCase()} · ${money(c.sonuclar[k].maliyet, cur)}/adet` : "sonuç yok"}</div></div>
                        <div className="shrink-0 font-semibold text-slate-900">{money(c.harcama, cur)}</div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}
          </>
        )}

        {/* Sohbet */}
        <section ref={chatRef} className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
          <h2 className="text-lg font-bold text-slate-900">💬 Koça sorun</h2>
          <p className="mb-3 text-sm text-slate-500">Hesabınızın güncel verisine bakarak cevaplarım.</p>
          <div className="max-h-[60vh] space-y-2 overflow-y-auto">
            {!v.messages.length && (
              <div className="flex flex-wrap gap-2">
                {SUGGEST.map((s) => <button key={s} onClick={() => send(s)} className="rounded-full bg-slate-100 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-200">{s}</button>)}
              </div>
            )}
            {v.messages.map((m, i) => (
              <div key={i} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
                <div className={`max-w-[88%] whitespace-pre-wrap rounded-2xl px-3.5 py-2.5 text-[15px] leading-relaxed ${m.role === "user" ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-800"}`}>{m.content}</div>
              </div>
            ))}
            {busy && <div className="text-sm text-slate-500">Hesabınıza bakıyorum…</div>}
            <div ref={end} />
          </div>
          <form onSubmit={(e) => { e.preventDefault(); send(); }} className="mt-3 flex gap-2">
            <textarea value={q} onChange={(e) => setQ(e.target.value)} rows={2} maxLength={1500} placeholder="Sorunuzu yazın…"
                      onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
                      className="flex-1 resize-none rounded-xl border border-slate-200 px-3 py-2 text-[15px] focus:border-indigo-400 focus:outline-none" />
            <button disabled={busy || !q.trim()} className="rounded-xl bg-indigo-600 px-5 text-sm font-semibold text-white disabled:opacity-50">Gönder</button>
          </form>
          {err && <p className="mt-2 text-sm text-rose-700">{err}</p>}
        </section>

        <footer className="space-y-1 pt-2 text-center text-xs text-slate-400">
          <p>Bu koç, Furkan Talay&apos;ın yöntemleriyle eğitilmiş bir yapay zekâdır. Önerileri kontrol ederek uygulayın; sonuç garantisi verilmez.</p>
          <p>© Dijital Bir Adam · dijitalbiradam.com</p>
        </footer>
      </main>
    </div>
  );
}
