/* eslint-disable @next/next/no-img-element */
import { dateTime, tl } from "@/lib/format";
import type { Receipt, ReceiptAccount } from "@/lib/receipts";
import { RECEIPT_STATUS } from "./ReceiptList";

/** Dekont görselleri: küçük resim (PDF'te simge), tıklayınca tam boyut; altında okunan tutar, gönderen ve kontrol sonucu. */
export default function ReceiptGallery({ rows, urls, sales = [], accounts = [] }: {
  rows: Receipt[]; urls: Record<string, string>; sales?: { id: number; label: string }[]; accounts?: ReceiptAccount[];
}) {
  if (!rows.length) return <p className="text-sm text-slate-500">Henüz dekont yok.</p>;
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
      {rows.map((r) => {
        const url = urls[r.path];
        const [sl, sc] = RECEIPT_STATUS[r.check_status] ?? [r.check_status, ""];
        const c = (r.check_result ?? {}) as Record<string, string | number | null>;
        const sale = sales.find((s) => s.id === r.sale_id);
        return (
          <div key={r.id} className="space-y-1 rounded-lg border border-slate-200 p-2 text-xs">
            <a href={url} target="_blank" rel="noopener noreferrer" className="block">
              {r.mime?.startsWith("image/") && url
                ? <img src={url} alt="Dekont" className="h-40 w-full rounded bg-slate-50 object-contain" />
                : <div className="flex h-40 items-center justify-center rounded bg-slate-50 text-4xl">📄</div>}
            </a>
            <span className={`pill ${sc}`}>{sl}</span>
            {c.tutar != null && <div>Dekontta: <b>{tl(Number(c.tutar))}</b></div>}
            {r.declared_amount != null && <div className="text-slate-600">Kayıtta: {tl(r.declared_amount)}</div>}
            {c.gonderen && <div>Gönderen: {String(c.gonderen)}</div>}
            {r.account_key && <div>Hesap: {accounts.find((a) => a.key === r.account_key)?.name ?? r.account_key}</div>}
            {c.tarih && <div>Dekont tarihi: {String(c.tarih)}</div>}
            {sale && <div className="text-slate-600">Satış: {sale.label}</div>}
            {r.check_status === "uyusmazlik" && c.ozet && <div className="font-medium text-red-700">{String(c.ozet)}</div>}
            <div className="text-slate-500">{dateTime(r.created_at)}{r.uploader?.full_name ? ` · ${r.uploader.full_name}` : ""}</div>
          </div>
        );
      })}
    </div>
  );
}
