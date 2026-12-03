"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export type Acc = {
  id: number; owner_name: string; ad_account_id: string; link_token: string; active: boolean; note: string | null;
  last_check: { ok?: boolean; name?: string; currency?: string; error?: string; at?: string } | null;
  last_report_at: string | null; created_at: string; questions: number;
  latest: { id: number; period_start: string; period_end: string; report: string; created_at: string } | null;
};
const dt = (v: string | null | undefined) => (v ? new Date(v).toLocaleString("tr-TR", { timeZone: "Europe/Istanbul", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—");

export default function CoachAdmin({ accounts }: { accounts: Acc[] }) {
  const router = useRouter();
  const sb = createClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<Record<number, string>>({});
  const [open, setOpen] = useState<number | null>(accounts[0]?.id ?? null);
  const [form, setForm] = useState({ name: "", act: "", note: "" });
  const [err, setErr] = useState("");

  const fn = async (action: string, id: number) => {
    setBusy(`${action}-${id}`); setMsg((m) => ({ ...m, [id]: "" }));
    const { data: { session } } = await sb.auth.getSession();
    const r = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/ad-coach`, {
      method: "POST",
      headers: { "content-type": "application/json", apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, Authorization: `Bearer ${session?.access_token ?? ""}` },
      body: JSON.stringify({ action, account_id: id }),
    });
    const b = await r.json().catch(() => ({}));
    setBusy(null);
    if (!r.ok || b.error || b.ok === false) setMsg((m) => ({ ...m, [id]: "❌ " + (b.error ?? "Hata") }));
    else setMsg((m) => ({ ...m, [id]: action === "check" ? `✅ Erişim var: ${b.name} (${b.currency})` : "✅ Rapor hazırlandı" }));
    router.refresh();
  };
  const add = async (e: React.FormEvent) => {
    e.preventDefault(); setErr("");
    const act = form.act.replace(/\D/g, "");
    if (!form.name.trim() || act.length < 6) { setErr("Ad ve reklam hesabı numarasını yazın."); return; }
    const { data: me } = await sb.from("profiles").select("company_id").single();
    const { error } = await sb.from("coach_accounts").insert({ company_id: me?.company_id, owner_name: form.name.trim(), ad_account_id: act, note: form.note.trim() || null });
    if (error) { setErr(error.message); return; }
    setForm({ name: "", act: "", note: "" }); router.refresh();
  };
  const [guideCopied, setGuideCopied] = useState(false);
  const toggle = async (a: Acc) => { await sb.from("coach_accounts").update({ active: !a.active }).eq("id", a.id); router.refresh(); };
  const link = (a: Acc) => `${typeof window !== "undefined" ? window.location.origin : ""}/koc/${a.link_token}`;

  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm text-slate-700">📘 <b>Bağlantı rehberi</b> — öğrenciye gönderin, reklam hesabını 2 dakikada koça bağlasın.</div>
        <div className="flex gap-2">
          <a className="btn-light" href="/koc/baglan" target="_blank" rel="noreferrer">👁 Aç</a>
          <button className="btn-light" onClick={() => { navigator.clipboard.writeText(`${window.location.origin}/koc/baglan`); setGuideCopied(true); }}>{guideCopied ? "✓ Kopyalandı" : "🔗 Linki kopyala"}</button>
        </div>
      </div>
      {accounts.map((a) => (
        <div key={a.id} className={`card ${a.active ? "" : "opacity-60"}`}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div className="text-lg font-semibold">{a.owner_name} {!a.active && <span className="text-xs text-slate-500">(kapalı)</span>}</div>
              <div className="text-sm text-slate-600">Reklam hesabı: <span className="font-mono">act_{a.ad_account_id}</span>
                {a.last_check?.ok && <> · {a.last_check.name} · {a.last_check.currency}</>}</div>
              <div className="text-xs text-slate-500">
                Erişim: {a.last_check ? (a.last_check.ok ? <span className="text-emerald-700">✅ var</span> : <span className="text-red-700">❌ {a.last_check.error}</span>) : "kontrol edilmedi"}
                {" · "}Son rapor: {dt(a.last_report_at)} · Soru: {a.questions}{a.note ? ` · ${a.note}` : ""}
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button className="btn-light" disabled={!!busy} onClick={() => fn("check", a.id)}>{busy === `check-${a.id}` ? "…" : "🔌 Erişimi kontrol et"}</button>
              <button className="btn" disabled={!!busy} onClick={() => fn("report", a.id)}>{busy === `report-${a.id}` ? "Hazırlanıyor (≈1 dk)…" : "📈 Rapor hazırla"}</button>
              <a className="btn-light" href={`/koc/${a.link_token}`} target="_blank" rel="noreferrer">👁 Öğrenci sayfası</a>
              <button className="btn-light" onClick={() => { navigator.clipboard.writeText(link(a)); setMsg((m) => ({ ...m, [a.id]: "🔗 Bağlantı kopyalandı" })); }}>🔗 Bağlantıyı kopyala</button>
              <button className="btn-light" onClick={() => toggle(a)}>{a.active ? "Kapat" : "Aç"}</button>
            </div>
          </div>
          {msg[a.id] && <p className="mt-2 text-sm">{msg[a.id]}</p>}
          {a.latest && (
            <div className="mt-3">
              <button className="text-sm text-blue-700 underline" onClick={() => setOpen(open === a.id ? null : a.id)}>
                {open === a.id ? "Raporu gizle" : `Son raporu göster (${a.latest.period_start} – ${a.latest.period_end})`}</button>
              {open === a.id && <div className="mt-2 whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-sm leading-relaxed">{a.latest.report}</div>}
            </div>
          )}
        </div>
      ))}

      <form onSubmit={add} className="card space-y-2">
        <h2 className="font-semibold">➕ Hesap ekle</h2>
        <p className="text-xs text-slate-600">Önce kişi, reklam hesabını Business Manager&apos;dan Dijital Bir Adam işletmesine <b>iş ortağı</b> olarak, yalnız <b>“Performansı görüntüle”</b> yetkisiyle paylaşmalı. Sonra buraya ekleyip “Erişimi kontrol et”e basın.</p>
        <div className="grid gap-2 sm:grid-cols-3">
          <input className="input" placeholder="Ad Soyad" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <input className="input font-mono" placeholder="Reklam hesabı no (act_ olmadan)" value={form.act} onChange={(e) => setForm({ ...form, act: e.target.value })} />
          <input className="input" placeholder="Not (isteğe bağlı)" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
        </div>
        {err && <p className="text-sm text-red-700">{err}</p>}
        <button className="btn">Ekle</button>
      </form>
    </div>
  );
}
