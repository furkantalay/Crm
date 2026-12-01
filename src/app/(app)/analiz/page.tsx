import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { date, dateTime, tl } from "@/lib/format";

type Row = Record<string, string | number | null>;
type Board = {
  untouched: Row[]; stale: Row[]; unassigned: number; thin_notes: Row[]; no_followup: Row[];
  overdue_tasks: Row[]; discounts: Row[]; receipts: Row[]; today: Row[];
  missed: { total: number; fast: number; late: number; never: number; avg_min: number | null };
};

const s = (v: unknown) => (v == null ? "" : String(v));
const n = (v: unknown) => Number(v ?? 0);
const ago = (v: unknown) => {
  const m = Math.round((Date.now() - Date.parse(s(v))) / 60000);
  if (!isFinite(m)) return "—";
  return m < 60 ? `${m} dk` : m < 1440 ? `${Math.round(m / 60)} sa` : `${Math.round(m / 1440)} gün`;
};
const receiptLabel: Record<string, string> = { uyusmazlik: "Uyuşmazlık", okunamadi: "Okunamadı", bekliyor: "Kontrol bekliyor" };

function Section({ id, title, hint, count, children }: { id: string; title: string; hint: string; count: number; children: React.ReactNode }) {
  return (
    <section id={id} className="card space-y-2">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-lg font-bold">{title} <span className={`ml-1 rounded-full px-2 text-sm ${count ? "bg-red-100 text-red-700" : "bg-emerald-100 text-emerald-700"}`}>{count}</span></h2>
      </div>
      <p className="text-xs text-slate-500">{hint}</p>
      {count ? <div className="overflow-x-auto">{children}</div> : <p className="text-sm text-emerald-700">Temiz ✓</p>}
    </section>
  );
}

const Cust = ({ id, name }: { id: unknown; name: unknown }) =>
  id ? <Link href={`/datalar/${s(id)}`} className="font-medium text-blue-700 hover:underline">{s(name) || "İsimsiz"}</Link> : <span>{s(name) || "—"}</span>;

export default async function AnalysisPage() {
  await requireRole(["admin", "analist"]);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("analysis_board");
  if (error || !data) return <p className="text-red-600">Analiz verisi alınamadı.</p>;
  const b = data as Board;

  const tiles = [
    { href: "#untouched", label: "Dokunulmamış yeni data", v: b.untouched.length },
    { href: "#no_followup", label: "Takip tarihi yok", v: b.no_followup.length },
    { href: "#thin_notes", label: "Boş / kısa not", v: b.thin_notes.length },
    { href: "#overdue", label: "Geciken görev", v: b.overdue_tasks.length },
    { href: "#discounts", label: "İndirimli satış (7 gün)", v: b.discounts.length },
    { href: "#receipts", label: "Dekont sorunu", v: b.receipts.length },
    { href: "#missed", label: "Dönülmeyen çağrı", v: n(b.missed?.never) + n(b.missed?.late) },
    { href: "/havuz", label: "Atanmamış (30 gün)", v: n(b.unassigned) },
  ];

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-3xl font-bold">🔎 Analiz</h1>
        <p className="text-sm text-slate-600">Günün kontrol listesi. Sayılar canlıdır; sayfayı yenileyince güncellenir.</p>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {tiles.map((t) => (
          <a key={t.label} href={t.href} className={`card p-4 hover:shadow ${t.v ? "border-l-4 border-red-400" : "border-l-4 border-emerald-400"}`}>
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t.label}</div>
            <div className="mt-1 text-2xl font-bold">{t.v}</div>
          </a>
        ))}
      </div>

      <section className="card space-y-2">
        <h2 className="text-lg font-bold">Bugün satışçılar</h2>
        <p className="text-xs text-slate-500">Bugün atanan datanın kaçına dokunuldu, kaç görüşme notu girildi, son görülme.</p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-slate-500"><th>Satışçı</th><th>Bugün gelen</th><th>Dokunulan</th><th>Görüşme notu</th><th>Ana hat araması</th><th>Satış</th><th>Son görülme</th></tr></thead>
            <tbody>
              {b.today.map((r) => {
                const gap = n(r.new_assigned) - n(r.new_touched);
                return (
                  <tr key={s(r.seller)} className="border-t">
                    <td className="py-1 font-medium">{s(r.seller)}</td>
                    <td>{n(r.new_assigned)}</td>
                    <td className={gap > 0 ? "font-semibold text-red-600" : ""}>{n(r.new_touched)}{gap > 0 ? ` (−${gap})` : ""}</td>
                    <td>{n(r.notes)}</td><td>{n(r.calls)}</td><td>{n(r.sales)}</td>
                    <td className="text-slate-500">{r.last_seen ? `${ago(r.last_seen)} önce` : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <Section id="untouched" title="Dokunulmamış yeni datalar" count={b.untouched.length}
        hint="Son 3 günde atanmış, üzerinden 2 saatten fazla geçmiş ve hiç işlem görmemiş datalar.">
        <table className="w-full text-sm"><thead><tr className="text-left text-slate-500"><th>Kişi</th><th>Satışçı</th><th>Atandı</th><th>Bekliyor</th></tr></thead>
          <tbody>{b.untouched.map((r) => (
            <tr key={s(r.id)} className="border-t"><td className="py-1"><Cust id={r.id} name={r.name} /></td><td>{s(r.seller)}</td><td>{dateTime(s(r.assigned_at))}</td><td className="font-semibold text-red-600">{ago(r.assigned_at)}</td></tr>
          ))}</tbody></table>
      </Section>

      <Section id="no_followup" title="Dönüş denmiş ama takip tarihi yok" count={b.no_followup.length}
        hint="Dün ve bugün notunda “dönüş yapacak / düşünecek / tekrar ara” geçen ama takip tarihi girilmemiş görüşmeler.">
        <table className="w-full text-sm"><thead><tr className="text-left text-slate-500"><th>Kişi</th><th>Satışçı</th><th>Not</th><th>Zaman</th></tr></thead>
          <tbody>{b.no_followup.map((r, i) => (
            <tr key={i} className="border-t"><td className="py-1"><Cust id={r.id} name={r.name} /></td><td>{s(r.seller)}</td><td className="text-slate-600">{s(r.note)}</td><td className="whitespace-nowrap">{dateTime(s(r.at))}</td></tr>
          ))}</tbody></table>
      </Section>

      <Section id="thin_notes" title="Boş veya çok kısa görüşme notları" count={b.thin_notes.length}
        hint="Dün ve bugün 15 karakterden kısa girilmiş görüşme notları.">
        <table className="w-full text-sm"><thead><tr className="text-left text-slate-500"><th>Kişi</th><th>Satışçı</th><th>Not</th><th>Zaman</th></tr></thead>
          <tbody>{b.thin_notes.map((r, i) => (
            <tr key={i} className="border-t"><td className="py-1"><Cust id={r.id} name={r.name} /></td><td>{s(r.seller)}</td><td className="text-slate-600">{s(r.note) || <i>boş</i>}</td><td className="whitespace-nowrap">{dateTime(s(r.at))}</td></tr>
          ))}</tbody></table>
      </Section>

      <Section id="stale" title="7+ gündür dokunulmamış datalar" count={b.stale.length}
        hint="Son 60 günde atanmış, 7 günden uzun süredir işlem görmemiş datalar (satışçı bazında).">
        <table className="w-full text-sm"><tbody>{b.stale.map((r) => (
          <tr key={s(r.seller)} className="border-t"><td className="py-1 font-medium">{s(r.seller)}</td><td className="font-semibold">{n(r.n)} data</td></tr>
        ))}</tbody></table>
      </Section>

      <Section id="overdue" title="Geciken görevler" count={b.overdue_tasks.length} hint="Süresi geçmiş ve hâlâ açık görevler.">
        <table className="w-full text-sm"><thead><tr className="text-left text-slate-500"><th>Görev</th><th>Kimde</th><th>Son tarih</th><th>Gecikme</th></tr></thead>
          <tbody>{b.overdue_tasks.map((r) => (
            <tr key={s(r.id)} className="border-t"><td className="py-1">{s(r.title)}</td><td>{s(r.who)}</td><td>{dateTime(s(r.due_at))}</td><td className="font-semibold text-red-600">{ago(r.due_at)}</td></tr>
          ))}</tbody></table>
      </Section>

      <Section id="discounts" title="Liste fiyatının altındaki satışlar (son 7 gün)" count={b.discounts.length}
        hint="Satış tutarı, satılan ürünlerin liste fiyatı toplamından düşük olanlar.">
        <table className="w-full text-sm"><thead><tr className="text-left text-slate-500"><th>Kişi</th><th>Satışçı</th><th>Tarih</th><th>Satış</th><th>Liste</th><th>İndirim</th></tr></thead>
          <tbody>{b.discounts.map((r) => (
            <tr key={s(r.sale_id)} className="border-t"><td className="py-1"><Cust id={r.customer_id} name={r.name} /></td><td>{s(r.seller)}</td><td>{date(s(r.date))}</td><td>{tl(n(r.amount))}</td><td>{tl(n(r.list))}</td><td className="font-semibold text-amber-700">%{n(r.pct)}</td></tr>
          ))}</tbody></table>
      </Section>

      <Section id="receipts" title="Dekont sorunları (son 7 gün)" count={b.receipts.length} hint="Uyuşmazlık çıkan, okunamayan ya da kontrol bekleyen dekontlar.">
        <table className="w-full text-sm"><thead><tr className="text-left text-slate-500"><th>Kişi</th><th>Yükleyen</th><th>Durum</th><th>Zaman</th></tr></thead>
          <tbody>{b.receipts.map((r) => (
            <tr key={s(r.id)} className="border-t"><td className="py-1"><Cust id={r.customer_id} name={r.name} /></td><td>{s(r.who)}</td><td>{receiptLabel[s(r.status)] ?? s(r.status)}</td><td>{dateTime(s(r.at))}</td></tr>
          ))}</tbody></table>
      </Section>

      <section id="missed" className="card space-y-1">
        <h2 className="text-lg font-bold">Cevapsız çağrılar (dün + bugün)</h2>
        <p className="text-sm">Toplam <b>{n(b.missed?.total)}</b> · 10 dk içinde dönülen <b className="text-emerald-700">{n(b.missed?.fast)}</b> · geç dönülen <b className="text-amber-700">{n(b.missed?.late)}</b> · hiç dönülmeyen <b className="text-red-600">{n(b.missed?.never)}</b>{b.missed?.avg_min != null ? ` · ortalama dönüş ${Math.round(n(b.missed.avg_min))} dk` : ""}</p>
        <Link href="/aramalar/rapor" className="text-sm text-blue-700 hover:underline">Arama raporuna git →</Link>
      </section>
    </div>
  );
}
