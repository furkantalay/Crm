import Link from "next/link";
import { getMe, isStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getSellers, linker } from "@/lib/data";
import { date, dateTime, num, todayIst } from "@/lib/format";
import ActionForm from "@/components/ActionForm";
import { redistribute, updateSatisfaction } from "./actions";

type SP = Promise<Record<string, string | undefined>>;
const STATUS: Record<string, string> = { bekliyor: "Bekliyor", arandi: "Arandı", ulasilamadi: "Ulaşılamadı", memnun: "Memnun", baslamadi: "Eğitime başlamadı", sikayet_var: "Şikayet Var" };
const PAGE = 50;

export default async function SatisfactionPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const me = await getMe();
  const staff = isStaff(me.role);
  const supabase = await createClient();
  const sellers = await getSellers();
  const allPeople = await getSellers(true);
  const page = Math.max(1, Number(sp.page) || 1);
  const manager = me.role === "admin" || me.role === "yonetici";
  const view = sp.gorunum ?? (staff ? "tum" : "bugun");
  const today = todayIst();
  const sat = (me.company.settings?.satisfaction ?? {}) as { review_url?: string };
  const reviewUrl = sat.review_url ?? "";
  const { data: report } = manager && view === "rapor"
    ? await supabase.rpc("satisfaction_report_me", { p_day: sp.gun || today })
    : { data: null };

  let q = supabase.from("satisfaction_calls")
    .select("id, customer_id, status, note, called_at, created_at, due_on, pitched_trainings, pitched_ads, review_asked, review_link_sent, review_done, review_followup_on, sale:sales(order_date, amount), customer:customers(full_name, phone, sector), sold:profiles!satisfaction_calls_sold_by_fkey(full_name), resp:profiles!satisfaction_calls_responsible_id_fkey(full_name)", { count: "exact" })
    .range((page - 1) * PAGE, page * PAGE - 1);
  if (view === "bugun") {
    q = q.or(`and(status.in.(bekliyor,ulasilamadi,baslamadi),due_on.lte.${today}),and(status.eq.memnun,review_done.not.is.true,review_followup_on.lte.${today})`)
      .order("due_on", { ascending: true });
    if (!staff) q = q.eq("responsible_id", me.id);
  } else q = q.order("created_at", { ascending: false });
  if (sp.sorumlu) q = q.eq("responsible_id", sp.sorumlu);
  if (sp.durum) q = q.eq("status", sp.durum);
  if (sp.bas) q = q.gte("created_at", `${sp.bas}T00:00:00+03:00`);
  if (sp.bit) q = q.lte("created_at", `${sp.bit}T23:59:59+03:00`);
  if (sp.q) q = q.ilike("note", `%${sp.q.replace(/[%_]/g, "")}%`);
  const { data, count, error } = await q;

  type Row = { id: number; customer_id: number; status: string; note: string | null; called_at: string | null; created_at: string;
    due_on: string | null; pitched_trainings: boolean | null; pitched_ads: boolean | null; review_asked: boolean | null;
    review_link_sent: boolean | null; review_done: boolean | null; review_followup_on: string | null;
    sale: { order_date: string; amount: number } | null; customer: { full_name: string; phone: string; sector: string | null } | null;
    sold: { full_name: string } | null; resp: { full_name: string } | null };
  const rows = (data ?? []) as unknown as Row[];
  // Satışçı başkasının müşterisini memnuniyet için arıyorsa müşteri kaydını göremez; isim/telefon/eğitim ayrıca gelir.
  const own = new Set(rows.filter((r) => r.customer).map((r) => r.id)); // müşteri sayfasını açabildikleri
  const training = new Map<number, string>();
  if (rows.length) {
    const { data: info } = await supabase.rpc("satisfaction_customer_info", { p_ids: [...new Set(rows.map((r) => r.customer_id))] });
    const byId = new Map(((info ?? []) as { id: number; full_name: string; phone: string; sector: string | null; training: string | null }[]).map((c) => [Number(c.id), c]));
    rows.forEach((r) => {
      const c = byId.get(Number(r.customer_id));
      if (!c) return;
      if (!r.customer) r.customer = { full_name: c.full_name, phone: c.phone, sector: c.sector };
      if (c.training) training.set(r.id, c.training);
    });
  }
  const pages = Math.max(1, Math.ceil((count ?? 0) / PAGE));
  const link = linker("/memnuniyet", sp);

  return (
    <div className="space-y-4">
      <h1 className="text-3xl font-bold">Memnuniyet Araması Listesi</h1>

      <div className="flex flex-wrap gap-2 text-sm">
        <Link href="/memnuniyet?gorunum=bugun" className={view === "bugun" ? "btn" : "btn-light"}>📞 Bugün aranacaklar</Link>
        <Link href="/memnuniyet?gorunum=tum" className={view === "tum" ? "btn" : "btn-light"}>Tüm kayıtlar</Link>
        {manager && <Link href="/memnuniyet?gorunum=rapor" className={view === "rapor" ? "btn" : "btn-light"}>📊 Günlük rapor</Link>}
      </div>

      <div className="card border-l-4 border-green-500 text-sm">
        <b>Memnuniyet araması zorunludur.</b> Her aramada: (1) memnuniyetini sorun, (2) diğer eğitimlerimizi ve reklam yönetimini anlatın,
        (3) memnun olan herkesten <b>Google yorumu</b> isteyin ve linki WhatsApp&apos;tan gönderin. Yorum yapmayanlar 3 gün sonra, eğitime henüz başlamayanlar (&quot;Eğitime başlamadı&quot; seçin ya da notta yazın) 15 gün sonra tekrar listenize düşer.
        {reviewUrl && <> Yorum linki: <a href={reviewUrl} target="_blank" rel="noopener noreferrer" className="font-medium text-blue-700 underline">{reviewUrl}</a></>}
      </div>

      {view === "rapor" && manager && (
        <div className="card space-y-3 text-sm">
          <form className="flex items-end gap-2" action="/memnuniyet">
            <input type="hidden" name="gorunum" value="rapor" />
            <div><label className="label">Gün</label><input type="date" name="gun" defaultValue={sp.gun || today} className="input" /></div>
            <button className="btn">Göster</button>
          </form>
          <table className="w-full text-left">
            <thead className="text-xs text-slate-500"><tr><th>Satışçı</th><th>Arama</th><th>Memnun</th><th>Şikâyet</th><th>Ulaşılamadı</th><th>Diğer eğitim anlattı</th><th>Reklam yönetimi anlattı</th><th>Yorum istedi</th><th>Link gönderdi</th><th>Yorum yaptı</th><th>Bekleyen</th></tr></thead>
            <tbody>
              {((report ?? []) as Record<string, string | number>[]).map((r) => (
                <tr key={String(r.ad)} className="border-t">
                  <td className="py-1 font-medium">{r.ad}</td><td>{r.aranan}</td><td>{r.memnun}</td><td>{r.sikayet}</td><td>{r.ulasilamadi}</td>
                  <td>{r.diger_egitim}</td><td>{r.reklam_yonetimi}</td><td>{r.yorum_istendi}</td><td>{r.link_gonderildi}</td><td>{r.yorum_yapti}</td>
                  <td className={Number(r.bekleyen) > 0 ? "font-semibold text-red-700" : ""}>{r.bekleyen}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-xs text-slate-500">Sayılar o gün güncellenen kayıtlardan hesaplanır. Bekleyen: vadesi gelmiş ve aranmamış memnuniyet araması.</p>
        </div>
      )}

      {staff && me.role !== "teknik" && (
        <div className="card border-l-4 border-blue-500">
          <h2 className="mb-1 text-lg font-semibold">Memnuniyet Datalarını Yeniden Dağıt</h2>
          <p className="mb-3 text-sm text-slate-600">İşten ayrılan veya iş yükü değişen satışçının memnuniyet aramalarını aktif satışçılara eşit dağıtabilirsiniz. <b>Satışı yapan kişi bilgisi değişmez</b>; yalnızca aramayı yapacak sorumlu değişir.</p>
          <ActionForm action={redistribute} submitLabel="Memnuniyet Datalarını Dağıt" className="space-y-3"
                      confirm="Seçilen kayıtların sorumlusu değişecek. Devam edilsin mi?">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <div><label className="label">Mevcut sorumlu</label>
                <select name="from_id" className="input" defaultValue="" required><option value="" disabled>Seçiniz</option>
                  {allPeople.map((s) => <option key={s.id} value={s.id}>{s.full_name}{s.is_active ? "" : " (pasif)"}</option>)}</select></div>
              <div><label className="label">Dağıtılacak aktif satışçılar</label>
                <div className="max-h-36 overflow-y-auto rounded-lg border border-slate-200 p-2 text-sm">
                  {sellers.map((s) => (
                    <label key={s.id} className="flex items-center gap-2"><input type="checkbox" name="to_ids" value={s.id} />{s.full_name}</label>
                  ))}
                </div></div>
              <div><label className="label">Kapsam</label>
                <select name="scope" className="input" defaultValue="bekliyor">
                  <option value="bekliyor">Sadece bekleyenler</option><option value="hepsi">Tüm kayıtlar</option></select></div>
            </div>
          </ActionForm>
        </div>
      )}

      <form className="card grid grid-cols-2 gap-3 md:grid-cols-6" action="/memnuniyet">
        {staff && (
          <div><label className="label">Sorumlu</label>
            <select name="sorumlu" defaultValue={sp.sorumlu ?? ""} className="input"><option value="">Tümü</option>
              {allPeople.map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}</select></div>
        )}
        <div><label className="label">Durum</label>
          <select name="durum" defaultValue={sp.durum ?? ""} className="input"><option value="">Tümü</option>
            {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
        <div><label className="label">Başlangıç</label><input type="date" name="bas" defaultValue={sp.bas} className="input" /></div>
        <div><label className="label">Bitiş</label><input type="date" name="bit" defaultValue={sp.bit} className="input" /></div>
        <div><label className="label">Notta ara</label><input name="q" defaultValue={sp.q} className="input" /></div>
        <div className="flex items-end gap-2"><button className="btn flex-1">Filtrele</button><Link href="/memnuniyet" className="btn-light">Temizle</Link></div>
      </form>

      <p className="text-sm text-slate-600"><b>{num(count)}</b> kayıt</p>
      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error.message}</p>}

      <div className="card overflow-x-auto p-0">
        <table className="w-full">
          <thead className="bg-slate-50"><tr>
            <th className="th">Müşteri</th><th className="th">Aldığı Eğitim</th><th className="th">Sektör</th><th className="th">Satışı Yapan</th>
            {staff && <th className="th">Sorumlu</th>}<th className="th">Satış Tarihi</th><th className="th">Aranacağı gün</th><th className="th">Arama</th><th className="th min-w-96">Durum / Not</th>
          </tr></thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="td">{own.has(r.id)
                    ? <Link href={`/datalar/${r.customer_id}`} className="font-medium text-blue-700 hover:underline">{r.customer?.full_name}</Link>
                    : <span className="font-medium">{r.customer?.full_name ?? "—"}</span>}
                  <div className="text-xs text-slate-500">{r.customer?.phone ? <a href={`tel:${r.customer.phone}`} className="hover:underline">{r.customer.phone}</a> : null}</div></td>
                <td className="td max-w-56 text-sm">{training.get(r.id) ?? "-"}</td>
                <td className="td max-w-40 truncate">{r.customer?.sector ?? "-"}</td>
                <td className="td">{r.sold?.full_name ?? "-"}</td>
                {staff && <td className="td">{r.resp?.full_name ?? "-"}</td>}
                <td className="td whitespace-nowrap">{date(r.sale?.order_date)}</td>
                <td className={`td whitespace-nowrap ${r.due_on && r.due_on < today && ["bekliyor", "ulasilamadi", "baslamadi"].includes(r.status) ? "font-semibold text-red-700" : ""}`}>
                  {date(r.due_on)}{r.status === "memnun" && !r.review_done && r.review_followup_on && <div className="text-xs text-amber-700">Yorum kontrolü: {date(r.review_followup_on)}</div>}</td>
                <td className="td whitespace-nowrap">{dateTime(r.called_at)}</td>
                <td className="td">
                  <ActionForm action={updateSatisfaction} submitLabel="Kaydet" resetOnSuccess={false} className="flex flex-wrap items-center gap-2">
                    <input type="hidden" name="id" value={r.id} />
                    <select name="status" defaultValue={r.status} className="input w-36">
                      {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
                    <input name="note" defaultValue={r.note ?? ""} placeholder="Ne konuştunuz?" className="input min-w-48 flex-1" />
                    <div className="flex w-full flex-wrap gap-3 text-xs">
                      <label className="flex items-center gap-1"><input type="checkbox" name="pitched_trainings" defaultChecked={!!r.pitched_trainings} /> Diğer eğitimleri anlattım</label>
                      <label className="flex items-center gap-1"><input type="checkbox" name="pitched_ads" defaultChecked={!!r.pitched_ads} /> Reklam yönetimini anlattım</label>
                      <label className="flex items-center gap-1"><input type="checkbox" name="review_asked" defaultChecked={!!r.review_asked} /> Google yorumu istedim</label>
                      <label className="flex items-center gap-1"><input type="checkbox" name="review_link_sent" defaultChecked={!!r.review_link_sent} /> Linki gönderdim</label>
                      <label className="flex items-center gap-1"><input type="checkbox" name="review_done" defaultChecked={!!r.review_done} /> Yorum yaptı</label>
                      {reviewUrl && r.customer?.phone && (
                        <a target="_blank" rel="noopener noreferrer" className="font-medium text-green-700 underline"
                           href={`https://wa.me/${r.customer.phone.replace(/\D/g, "")}?text=${encodeURIComponent(
                             `Merhaba ${(r.customer.full_name ?? "").split(" ")[0]}, Dijital Bir Adam eğitiminden memnun kaldığınızı duymak bizi çok mutlu etti. Deneyiminizi Google'da paylaşırsanız çok seviniriz, 1 dakikanızı alır: ${reviewUrl} Teşekkür ederiz!`)}`}>
                          📲 WhatsApp&apos;tan yorum linki gönder</a>
                      )}
                    </div>
                  </ActionForm>
                </td>
              </tr>
            ))}
            {!rows.length && <tr><td className="td py-8 text-center text-slate-500" colSpan={9}>{view === "bugun" ? "Bugün aranacak memnuniyet araması yok." : "Kayıt yok."}</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="flex items-center justify-center gap-2 text-sm">
        {page > 1 && <Link className="btn-light" href={link({ page: String(page - 1) })}>← Önceki</Link>}
        <span>Sayfa {page} / {pages}</span>
        {page < pages && <Link className="btn-light" href={link({ page: String(page + 1) })}>Sonraki →</Link>}
      </div>
    </div>
  );
}
