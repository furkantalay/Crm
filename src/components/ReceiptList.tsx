import { dateTime, tl } from "@/lib/format";
import type { Receipt } from "@/lib/receipts";

export const RECEIPT_STATUS: Record<string, [string, string]> = {
  bekliyor: ["Kontrol ediliyor", "bg-slate-100 text-slate-700"],
  uygun: ["✓ Uygun", "bg-green-100 text-green-800"],
  uyusmazlik: ["⚠️ Uyuşmuyor", "bg-red-100 text-red-800"],
  okunamadi: ["Okunamadı", "bg-amber-100 text-amber-800"],
  yoksayildi: ["✓ Yoksayıldı", "bg-slate-200 text-slate-700"],
};

/** Dekont listesi: dosya bağlantısı, yapay zekânın okuduğu tutar/gönderen ve kontrol sonucu. */
export default function ReceiptList({ rows, urls, showAmount = true }: { rows: Receipt[]; urls: Record<string, string>; showAmount?: boolean }) {
  if (!rows.length) return null;
  return (
    <ul className="space-y-1 text-xs">
      {rows.map((r) => {
        const [sl, sc] = RECEIPT_STATUS[r.check_status] ?? [r.check_status, ""];
        const c = (r.check_result ?? {}) as Record<string, string | number | null>;
        return (
          <li key={r.id} className="flex flex-wrap items-center gap-2 rounded bg-slate-50 px-2 py-1">
            {urls[r.path]
              ? <a href={urls[r.path]} target="_blank" rel="noopener noreferrer" className="font-medium text-blue-700 underline">🧾 Dekont</a>
              : <span>🧾 Dekont</span>}
            <span className={`pill ${sc}`}>{sl}</span>
            {showAmount && c.tutar != null && <span>Dekontta: <b>{tl(Number(c.tutar))}</b></span>}
            {c.gonderen && <span>Gönderen: {String(c.gonderen)}</span>}
            {c.tarih && <span>{String(c.tarih)}</span>}
            <span className="text-slate-500">{dateTime(r.created_at)}{r.uploader?.full_name ? ` · ${r.uploader.full_name}` : ""}</span>
            {r.check_status === "uyusmazlik" && c.ozet && <span className="w-full text-red-700">{String(c.ozet)}</span>}
          </li>
        );
      })}
    </ul>
  );
}
