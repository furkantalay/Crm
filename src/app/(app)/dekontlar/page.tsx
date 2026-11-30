/* eslint-disable @next/next/no-img-element */
import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { dateTime, tl, todayIst } from "@/lib/format";
import { receiptAccounts, receiptUrls } from "@/lib/receipts";
import { RECEIPT_STATUS } from "@/components/ReceiptList";
import ReceiptIgnore from "@/components/ReceiptIgnore";

type Row = {
  id: number; kind: string; customer_id: number | null; ad_client_id: number | null; period: string | null;
  declared_amount: number | null; account_key: string | null; path: string; mime: string | null; created_at: string; check_status: string;
  check_result: Record<string, string | number | null> | null;
  ignored_at: string | null; ignore_note: string | null; ignorer: { full_name: string } | null;
  uploader: { full_name: string } | null; customer: { full_name: string } | null; ad: { brand: string } | null;
  sale: { amount: number; payer_name: string | null; order_date: string } | null;
};

export default async function ReceiptsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const me = await requireRole(["admin", "yonetici", "analist"]);
  const sp = await searchParams;
  const admin = me.role === "admin";
  const canIgnore = me.role === "admin" || me.role === "yonetici";
  const month = sp.ay || todayIst().slice(0, 7);
  const kind = admin ? sp.tur ?? "" : "satis";
  const supabase = await createClient();
  const start = `${month}-01T00:00:00+03:00`;
  const [y, m] = month.split("-").map(Number);
  const next = `${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, "0")}-01T00:00:00+03:00`;
  let q = supabase.from("payment_receipts")
    .select("id, kind, customer_id, ad_client_id, period, declared_amount, account_key, path, mime, created_at, check_status, check_result, ignored_at, ignore_note, uploader:profiles!payment_receipts_uploaded_by_fkey(full_name), ignorer:profiles!payment_receipts_ignored_by_fkey(full_name), customer:customers(full_name), ad:ad_clients(brand), sale:sales(amount, payer_name, order_date)")
    .gte("created_at", start).lt("created_at", next).order("created_at", { ascending: false }).limit(500);
  if (kind) q = q.eq("kind", kind);
  if (sp.durum) q = q.eq("check_status", sp.durum);
  const { data } = await q;
  const rows = (data ?? []) as unknown as Row[];
  const urls = await receiptUrls(supabase, rows.map((r) => r.path));
  const total = (k: string) => rows.filter((r) => r.kind === k).reduce((t, r) => t + Number(r.check_result?.tutar ?? r.declared_amount ?? 0), 0);
  const accounts = receiptAccounts(me);
  const bad = rows.filter((r) => r.check_status === "uyusmazlik").length;

  return (
    <div className="space-y-4">
      <h1 className="text-3xl font-bold">🧾 Dekontlar</h1>
      <p className="text-sm text-slate-600">
        Yüklenen her dekontu yapay zekâ okur: tutarı, tarihi, gönderen adını ve işlem numarasını kayıtla karşılaştırır.
        Tutar tutmazsa ya da aynı dekont ikinci kez yüklenirse &ldquo;Uyuşmuyor&rdquo; olarak işaretlenir ve size bildirim gelir.
      </p>

      <form className="card flex flex-wrap items-end gap-3 text-sm" action="/dekontlar">
        <div><label className="label">Ay</label><input type="month" name="ay" defaultValue={month} className="input" /></div>
        {admin && (
          <div><label className="label">Tür</label>
            <select name="tur" defaultValue={kind} className="input"><option value="">Hepsi</option><option value="satis">Satış</option><option value="reklam">Reklam yönetimi</option></select></div>
        )}
        <div><label className="label">Durum</label>
          <select name="durum" defaultValue={sp.durum ?? ""} className="input"><option value="">Hepsi</option>
            {Object.entries(RECEIPT_STATUS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select></div>
        <button className="btn">Göster</button><Link href="/dekontlar" className="btn-light">Temizle</Link>
      </form>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <div className="card"><div className="text-sm text-slate-500">Dekont</div><div className="text-2xl font-bold">{rows.length}</div></div>
        <div className="card"><div className="text-sm text-slate-500">Uyuşmayan</div><div className={`text-2xl font-bold ${bad ? "text-red-700" : ""}`}>{bad}</div></div>
        <div className="card"><div className="text-sm text-slate-500">Satış dekontları</div><div className="text-2xl font-bold">{tl(total("satis"))}</div></div>
        {admin && <div className="card"><div className="text-sm text-slate-500">Reklam yönetimi dekontları</div><div className="text-2xl font-bold">{tl(total("reklam"))}</div><div className="text-xs text-slate-500">Sadece siz görürsünüz</div></div>}
      </div>

      <div className="card overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-xs text-slate-500">
            <tr><th></th><th>Tür</th><th>Müşteri / marka</th><th>Kayıttaki ad</th><th>Dekonttaki gönderen</th><th>Hesap / dekonttaki alıcı</th><th>Kayıttaki tutar</th><th>Dekonttaki tutar</th><th>Dekont tarihi</th><th>Durum</th><th>Yükleyen</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const c = r.check_result ?? {};
              const [sl, sc] = RECEIPT_STATUS[r.check_status] ?? [r.check_status, ""];
              const expected = r.sale?.amount ?? r.declared_amount;
              const read = c.tutar != null ? Number(c.tutar) : null;
              const amountOff = read != null && expected != null && Math.abs(read - Number(expected)) > 1;
              const name = r.kind === "satis" ? r.customer?.full_name : r.ad?.brand;
              const href = r.kind === "satis" ? `/datalar/${r.customer_id}` : "/reklam-yonetimi";
              return (
                <tr key={r.id} className="border-t align-top">
                  <td className="py-2">
                    <a href={urls[r.path]} target="_blank" rel="noopener noreferrer">
                      {r.mime?.startsWith("image/") && urls[r.path]
                        ? <img src={urls[r.path]} alt="Dekont" className="h-14 w-14 rounded object-cover" />
                        : <span className="text-2xl">📄</span>}
                    </a>
                  </td>
                  <td>{r.kind === "satis" ? "Satış" : `Reklam${r.period ? ` · ${r.period.slice(5, 7)}.${r.period.slice(0, 4)}` : ""}`}</td>
                  <td><Link href={href} className="text-blue-700 underline">{name ?? "-"}</Link></td>
                  <td>{r.sale?.payer_name || name || "-"}</td>
                  <td className={c.isim_uyumu === "farkli" ? "font-medium text-amber-700" : ""}>{c.gonderen ? String(c.gonderen) : "-"}</td>
                  <td>{accounts.find((a) => a.key === r.account_key)?.name ?? "-"}{c.alici && <div className="text-xs text-slate-500">{String(c.alici)}</div>}</td>
                  <td>{expected != null ? tl(Number(expected)) : "-"}</td>
                  <td className={amountOff ? "font-semibold text-red-700" : ""}>{read != null ? tl(read) : "-"}</td>
                  <td>{c.tarih ? String(c.tarih) : "-"}</td>
                  <td><span className={`pill ${sc}`}>{sl}</span>{r.check_status === "uyusmazlik" && c.ozet && <div className="mt-1 text-xs text-red-700">{String(c.ozet)}</div>}
                    {r.check_status === "yoksayildi" && <div className="mt-1 text-xs text-slate-500">{c.ozet && <div className="line-through">{String(c.ozet)}</div>}{r.ignorer?.full_name ?? ""}{r.ignored_at ? ` · ${dateTime(r.ignored_at)}` : ""}{r.ignore_note && <div className="italic">“{r.ignore_note}”</div>}</div>}
                    {canIgnore && ["uyusmazlik", "okunamadi", "yoksayildi"].includes(r.check_status) && <div className="mt-1"><ReceiptIgnore id={r.id} customerId={r.customer_id} ignored={r.check_status === "yoksayildi"} /></div>}</td>
                  <td className="text-xs text-slate-500">{r.uploader?.full_name}<br />{dateTime(r.created_at)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!rows.length && <p className="text-sm text-slate-500">Bu ay dekont yok.</p>}
      </div>
    </div>
  );
}
