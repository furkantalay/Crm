import Link from "next/link";
import { getMe } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { date, tl, todayIst } from "@/lib/format";
import ActionForm from "@/components/ActionForm";
import { actOffer } from "./actions";

type Offer = {
  id: number; customer_id: number; full_name: string; phone: string | null; city: string | null; sector: string | null;
  seller: string | null; base_seller: string | null; last_order_date: string; days: number;
  owned: string[]; suggested: string[]; status: string; attempts: number; callback_on: string | null;
  last_note: string | null; sale_amount: number | null; closed_at: string | null;
};
type Stats = {
  verilen: number; acik: number; konusulan: number; satildi: number; ciro: number; olumsuz: number; bakilmadi: number; havuz: number;
  satisci: { ad: string; verilen: number; bakilmadi: number; olumsuz: number; satildi: number; ciro: number }[];
  olumsuz_nedenler: string[];
};

const LABEL: Record<string, string> = {
  meta: "Meta Reklamcılığı", instagram: "Sıfırdan Instagram", geo: "Dijital Pazarlama & GEO",
  yapay_zeka: "Uygulamalı Yapay Zekâ", reklam_yonetimi: "Reklam yönetimi",
};
const PITCH: Record<string, string> = {
  instagram: "Reklama para vermeden de müşteri gelsin: içerik ve DM'den satış.",
  geo: "İşletmesi Google'da ve ChatGPT gibi yapay zekâ aramalarında çıksın.",
  yapay_zeka: "Kendi işinde yapay zekâyla zaman ve personel maliyeti kazansın.",
  meta: "Reklamı kendisi yönetsin, ajansa her ay para ödemesin.",
  reklam_yonetimi: "\"Öğrendim ama uğraşacak vaktim yok\" diyene: reklamlarını biz yönetelim.",
};
const STATUS: Record<string, [string, string]> = {
  yeni: ["Yeni", "bg-orange-100 text-orange-800"], tekrar: ["Tekrar aranacak", "bg-blue-100 text-blue-800"],
  satildi: ["Satıldı", "bg-green-100 text-green-800"], olumsuz: ["Olumsuz", "bg-slate-200 text-slate-700"],
  ulasilamadi: ["Ulaşılamadı", "bg-slate-200 text-slate-700"], bakilmadi: ["Bakılmadı", "bg-red-100 text-red-800"],
};

export default async function HotListPage({ searchParams }: { searchParams: Promise<{ k?: string }> }) {
  const me = await getMe();
  const { k } = await searchParams;
  const closed = k === "kapali";
  const manager = me.role === "admin" || me.role === "yonetici";
  const supabase = await createClient();
  const [{ data }, { data: st }] = await Promise.all([
    supabase.rpc("upsell_list", { p_scope: closed ? "kapali" : "acik" }),
    manager ? supabase.rpc("upsell_stats", { p_days: 30 }) : Promise.resolve({ data: null }),
  ]);
  const rows = (data ?? []) as Offer[];
  const stats = st as Stats | null;
  const prices = ((me.company.settings?.list_prices ?? {}) as Record<string, number>);
  const today = todayIst();

  return (
    <div className="space-y-4">
      <h1 className="text-3xl font-bold">🔥 Sıcak liste</h1>
      <p className="text-sm text-slate-600">
        Bunlar bizden eğitim almış, bizi tanıyan kişiler. Yeni müşteri bulmaktan çok daha kolay satılır.
        Her iş günü sabah listeniz yenilenir; 7 gün dokunulmayan kişi &ldquo;bakılmadı&rdquo; olarak yönetime düşer.
        Kişi teklif sonrası satın alırsa satış otomatik bu listeye işlenir.
      </p>

      <div className="card space-y-2 text-sm">
        <h2 className="text-lg font-semibold">Nasıl konuşulur?</h2>
        <ul className="list-disc space-y-1 pl-5 text-slate-700">
          <li>Satışla değil, ilgiyle açın: &ldquo;Eğitimi aldınız, reklamlarınız nasıl gidiyor?&rdquo; Önce dinleyin, sonuç aldıysa not edin (başarı hikâyesi olabilir).</li>
          <li>Anlattığı eksiğe göre tek bir eğitim önerin; hepsini birden saymayın.</li>
          <li>Fiyat web sitesindeki liste fiyatıdır. Eski öğrenci olmak indirim sebebi değil, zaten bizi tanıdığı için güvenerek alıyor.</li>
          <li>Almazsa nedenini mutlaka yazın; bu notlar ürün ve fiyat kararlarında kullanılıyor.</li>
        </ul>
      </div>

      {manager && stats && (
        <div className="card space-y-3 text-sm">
          <h2 className="text-lg font-semibold">Son 30 gün</h2>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-6">
            {[["Verilen", stats.verilen], ["Açık", stats.acik], ["Konuşulan", stats.konusulan], ["Satılan", stats.satildi],
              ["Bakılmadı", stats.bakilmadi], ["Kalan havuz", stats.havuz]].map(([l, v]) => (
              <div key={l as string} className="rounded-lg bg-slate-50 p-2"><div className="text-xs text-slate-500">{l}</div><div className="text-xl font-bold">{v as number}</div></div>
            ))}
          </div>
          <p>İkinci satış cirosu: <b>{tl(stats.ciro)}</b></p>
          {stats.satisci.length > 0 && (
            <table className="w-full text-left">
              <thead className="text-xs text-slate-500"><tr><th>Satışçı</th><th>Verilen</th><th>Bakılmadı</th><th>Olumsuz</th><th>Satış</th><th>Ciro</th></tr></thead>
              <tbody>{stats.satisci.map((s) => (
                <tr key={s.ad} className="border-t"><td>{s.ad}</td><td>{s.verilen}</td>
                  <td className={s.bakilmadi ? "font-semibold text-red-700" : ""}>{s.bakilmadi}</td>
                  <td>{s.olumsuz}</td><td>{s.satildi}</td><td>{tl(s.ciro)}</td></tr>))}</tbody>
            </table>
          )}
          {stats.olumsuz_nedenler.length > 0 && (
            <div><div className="font-medium">Son olumsuz nedenler</div>
              <ul className="list-disc pl-5 text-slate-700">{stats.olumsuz_nedenler.map((n, i) => <li key={i}>{n}</li>)}</ul></div>
          )}
        </div>
      )}

      <div className="flex gap-2 text-sm">
        <Link href="/sicak-liste" className={`pill ${!closed ? "bg-slate-900 text-white" : ""}`}>Açık</Link>
        <Link href="/sicak-liste?k=kapali" className={`pill ${closed ? "bg-slate-900 text-white" : ""}`}>Kapananlar (30 gün)</Link>
      </div>

      <div className="space-y-2">
        {rows.map((o) => {
          const [sl, sc] = STATUS[o.status] ?? [o.status, ""];
          const due = o.status === "tekrar" && o.callback_on && o.callback_on <= today;
          return (
            <div key={o.id} className={`card space-y-2 text-sm ${due ? "ring-2 ring-blue-300" : ""}`}>
              <div className="flex flex-wrap items-center gap-2">
                <b className="text-base">{o.full_name}</b>
                <span className={`pill ${sc}`}>{sl}</span>
                {o.phone && <a href={`tel:${o.phone}`} className="rounded-md bg-green-50 px-2 py-0.5 font-medium text-green-800 hover:bg-green-100">📞 {o.phone}</a>}
                {o.city && <span className="pill">{o.city}</span>}{o.sector && <span className="pill">{o.sector}</span>}
                {manager && o.seller && <span className="text-xs text-slate-500">→ {o.seller}</span>}
              </div>
              <div className="text-slate-700">
                Aldığı: <b>{o.owned.map((x) => LABEL[x] ?? x).join(", ")}</b> · {date(o.last_order_date)} ({o.days} gün önce)
                {o.base_seller && <> · satan: {o.base_seller}</>}
                {o.attempts > 0 && <> · {o.attempts} deneme</>}
                {o.callback_on && o.status === "tekrar" && <> · tekrar arama: <b>{date(o.callback_on)}</b></>}
              </div>
              <ul className="space-y-0.5">
                {o.suggested.map((x) => (
                  <li key={x}><b>{LABEL[x] ?? x}</b>{prices[x] ? ` (${tl(prices[x])})` : ""}: <span className="text-slate-600">{PITCH[x]}</span></li>
                ))}
              </ul>
              {o.last_note && <p className="rounded bg-slate-50 p-2 text-slate-700">📝 {o.last_note}</p>}
              {o.status === "satildi" && <p className="font-semibold text-green-700">Satış: {tl(o.sale_amount)}</p>}
              {!closed && (
                <ActionForm action={actOffer} submitLabel="Kaydet" className="flex flex-wrap items-end gap-2">
                  <input type="hidden" name="id" value={o.id} />
                  <select name="action" className="input w-auto" required defaultValue="">
                    <option value="" disabled>Sonuç…</option>
                    <option value="ulasilamadi">Ulaşılamadı</option>
                    <option value="ilgileniyor">İlgileniyor / tekrar ara</option>
                    <option value="olumsuz">Almıyor</option>
                  </select>
                  <input name="note" className="input min-w-[16rem] flex-1" placeholder="Ne konuştunuz? (almıyorsa nedeni zorunlu)" />
                  <input name="callback" type="date" className="input w-auto" min={today} title="Tekrar arama günü (ilgileniyorsa)" />
                </ActionForm>
              )}
            </div>
          );
        })}
        {!rows.length && (
          <p className="text-sm text-slate-500">
            {closed ? "Son 30 günde kapanan kayıt yok." : "Şu an listenizde kimse yok. Liste her iş günü sabah 09:50'de yenilenir."}
          </p>
        )}
      </div>
    </div>
  );
}
