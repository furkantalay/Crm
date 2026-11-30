import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { tl, todayIst } from "@/lib/format";
import ActionForm from "@/components/ActionForm";
import { saveFixedCost, saveSpend } from "./actions";

type R = Record<string, unknown> & { giren_turler: Record<string, number>; satis_turler: Record<string, { adet: number; tutar: number }> };
const n = (v: unknown) => Number(v ?? 0);

export default async function EndOfDayPage({ searchParams }: { searchParams: Promise<{ gun?: string }> }) {
  const me = await requireRole(["admin", "analist"]);
  const { gun } = await searchParams;
  const day = /^\d{4}-\d{2}-\d{2}$/.test(gun ?? "") ? gun! : todayIst();
  const supabase = await createClient();
  const [{ data: r }, { data: past }, { data: adv }] = await Promise.all([
    supabase.rpc("end_of_day_report_view", { p_day: day }),
    supabase.from("daily_reports").select("day, data").order("day", { ascending: false }).limit(14),
    supabase.from("daily_reports").select("advice").eq("day", day).maybeSingle(),
  ]);
  type Item = { baslik: string; kanit: string; yapilacak: string; etki: string };
  type Advice = { genel?: string; veri_uyarisi?: string; tavsiyeler?: Item[]; ticari?: Item[] };
  const advice = (adv?.advice ?? null) as Advice | null;
  const items = ((me.company?.settings as Record<string, unknown> | null)?.monthly_fixed_items ?? []) as { ad: string; tutar: number }[];
  const rep = r as R | null;
  const fixed = Number((me.company?.settings as Record<string, unknown> | null)?.monthly_fixed_cost ?? 0);
  const prev = new Date(Date.parse(day) - 864e5).toISOString().slice(0, 10), next = new Date(Date.parse(day) + 864e5).toISOString().slice(0, 10);

  const Stat = ({ label, value, sub }: { label: string; value: string; sub?: string }) => (
    <div className="card p-4"><div className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</div>
      <div className="mt-1 text-2xl font-bold">{value}</div>{sub && <div className="text-xs text-slate-500">{sub}</div>}</div>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-bold">📊 Gün sonu</h1>
        <div className="flex items-center gap-2 text-sm">
          <Link href={`/gun-sonu?gun=${prev}`} className="btn-light">←</Link>
          <form className="flex gap-2"><input type="date" name="gun" defaultValue={day} className="input" /><button className="btn-light">Göster</button></form>
          {day < todayIst() && <Link href={`/gun-sonu?gun=${next}`} className="btn-light">→</Link>}
        </div>
      </div>
      <p className="text-sm text-slate-600">Her akşam 20:30&apos;da bu rapor size bildirim olarak gelir. Bugünün sayıları canlıdır.</p>

      {rep && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Giren data" value={String(n(rep.giren_toplam))} sub={`yeni ${n(rep.giren_yeni)} · eski ${n(rep.giren_eski)}`} />
            <Stat label="Arama" value={String(n(rep.arama_toplam))} sub={`${n(rep.aranan_kisi)} kişi · cevapsız ${n(rep.cevapsiz_arama)}`} />
            <Stat label="Ulaşılamadı / kapalı" value={`${n(rep.ulasilamadi)} / ${n(rep.kapali)}`} sub={`${n(rep.not_sayisi)} görüşme notu`} />
            <Stat label="Satış" value={String(n(rep.satis_adet))} sub={`ciro ${tl(n(rep.ciro))}`} />
            <Stat label="Reklam harcaması" value={rep.reklam == null ? "Girilmedi" : tl(n(rep.reklam))} sub={rep.reklam_kaynak ? `kaynak: ${rep.reklam_kaynak}` : undefined} />
            <Stat label="Data başı maliyet" value={rep.data_basi_maliyet == null ? "—" : tl(n(rep.data_basi_maliyet))} sub={rep.satis_basi_maliyet == null ? undefined : `satış başı ${tl(n(rep.satis_basi_maliyet))}`} />
            <Stat label="Giderler" value={tl(n(rep.gider_toplam))} />
            <Stat label="Kâr" value={tl(n(rep.kar))} sub={`ciro ${tl(n(rep.ciro))} − gider`} />
          </div>

          {advice?.tavsiyeler?.length ? (
            <div className="card space-y-3">
              <h2 className="text-lg font-semibold">🧭 Yarın için tavsiyeler</h2>
              {advice.genel && <p className="text-sm text-slate-700">{advice.genel}</p>}
              <AdviceList items={advice.tavsiyeler} />
              {!!advice.ticari?.length && (<>
                <h3 className="pt-2 font-semibold">💼 Ticari ve ekonomik</h3>
                <AdviceList items={advice.ticari} />
              </>)}
              {advice.veri_uyarisi && <p className="text-xs text-slate-500">⚠️ {advice.veri_uyarisi}</p>}
            </div>
          ) : day < todayIst() ? null : <p className="text-sm text-slate-500">🧭 Tavsiyeler 20:30 raporuyla birlikte hazırlanır.</p>}

          <div className="grid gap-4 md:grid-cols-3">
            <div className="card text-sm">
              <h2 className="mb-2 font-semibold">Giren data (türüne göre)</h2>
              {Object.keys(rep.giren_turler).length ? Object.entries(rep.giren_turler).map(([k, v]) => <div key={k} className="flex justify-between"><span>{k}</span><b>{v}</b></div>)
                : <p className="text-slate-500">Yok</p>}
            </div>
            <div className="card text-sm">
              <h2 className="mb-2 font-semibold">Satış (data türüne göre)</h2>
              {Object.keys(rep.satis_turler).length ? Object.entries(rep.satis_turler).map(([k, v]) => <div key={k} className="flex justify-between"><span>{k}</span><b>{v.adet} · {tl(n(v.tutar))}</b></div>)
                : <p className="text-slate-500">Yok</p>}
            </div>
            <div className="card text-sm">
              <h2 className="mb-2 font-semibold">Gider dökümü</h2>
              <div className="flex justify-between"><span>Reklam</span><b>{tl(n(rep.gider_reklam))}</b></div>
              <div className="flex justify-between"><span>Satışçı primleri</span><b>{tl(n(rep.gider_prim))}</b></div>
              <div className="flex justify-between"><span>Ödeme komisyonları</span><b>{tl(n(rep.gider_odeme_komisyonu))}</b></div>
              <div className="flex justify-between"><span>Sabit gider (günlük pay)</span><b>{tl(n(rep.gider_sabit))}</b></div>
            </div>
          </div>
        </>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <div className="card">
          <h2 className="mb-1 font-semibold">Reklam harcaması ({day})</h2>
          <p className="mb-2 text-xs text-slate-500">Meta bağlantısı kurulunca otomatik dolacak; o zamana kadar buradan girin.</p>
          <ActionForm action={saveSpend} submitLabel="Kaydet" resetOnSuccess={false} className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="day" value={day} />
            <div><label className="label">Tutar (₺)</label><input name="amount" inputMode="decimal" defaultValue={rep?.reklam == null ? "" : String(rep.reklam)} className="input w-40" /></div>
          </ActionForm>
        </div>
        <div className="card">
          <h2 className="mb-1 font-semibold">Aylık sabit giderler</h2>
          <p className="mb-2 text-xs text-slate-500">Maaşlar, kira, abonelikler vb. toplamı. Rapor her güne aylık tutarın günlük payını düşer.</p>
          <ActionForm action={saveFixedCost} submitLabel="Kaydet" resetOnSuccess={false} className="flex flex-wrap items-end gap-2">
            <div><label className="label">Aylık toplam (₺)</label><input name="monthly_fixed_cost" inputMode="numeric" defaultValue={fixed ? String(fixed) : ""} className="input w-40" placeholder="600000" /></div>
          </ActionForm>
          {!!items.length && (
            <div className="mt-3 space-y-0.5 text-sm">
              {items.map((it) => <div key={it.ad} className="flex justify-between"><span>{it.ad}</span><b className={it.tutar < 0 ? "text-green-700" : ""}>{tl(it.tutar)}</b></div>)}
              <div className="flex justify-between border-t border-slate-200 pt-1"><span>Net</span><b>{tl(items.reduce((a, b) => a + Number(b.tutar), 0))}</b></div>
            </div>
          )}
        </div>
      </div>

      {!!past?.length && (
        <div className="card overflow-x-auto p-0">
          <table className="w-full text-sm"><thead><tr className="bg-slate-50 text-left">
            <th className="th">Gün</th><th className="th">Giren</th><th className="th">Arama</th><th className="th">Satış</th><th className="th">Ciro</th><th className="th">Reklam</th><th className="th">Kâr</th></tr></thead>
            <tbody>{past.map((p) => { const d = p.data as R; return (
              <tr key={p.day} className="border-t border-slate-100"><td className="td"><Link href={`/gun-sonu?gun=${p.day}`} className="text-blue-700 hover:underline">{p.day}</Link></td>
                <td className="td">{n(d.giren_toplam)}</td><td className="td">{n(d.arama_toplam)}</td><td className="td">{n(d.satis_adet)}</td>
                <td className="td">{tl(n(d.ciro))}</td><td className="td">{d.reklam == null ? "—" : tl(n(d.reklam))}</td><td className="td">{tl(n(d.kar))}</td></tr>); })}</tbody></table>
        </div>
      )}
    </div>
  );
}

function AdviceList({ items }: { items: { baslik: string; kanit: string; yapilacak: string; etki: string }[] }) {
  return (
    <ol className="space-y-3">
      {items.map((t, i) => (
        <li key={i} className="rounded-lg border border-slate-200 p-3 text-sm">
          <div className="flex flex-wrap items-center gap-2 font-semibold">
            <span>{i + 1}. {t.baslik}</span>
            <span className={`rounded-full px-2 py-0.5 text-xs ${t.etki === "yüksek" ? "bg-red-100 text-red-800" : t.etki === "orta" ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-700"}`}>etki: {t.etki}</span>
          </div>
          <div className="mt-1 text-slate-600"><b>Kanıt:</b> {t.kanit}</div>
          <div className="mt-1"><b>Yapılacak:</b> {t.yapilacak}</div>
        </li>
      ))}
    </ol>
  );
}
