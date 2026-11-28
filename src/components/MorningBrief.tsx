import Link from "next/link";
import { dateTime } from "@/lib/format";
import { ackBrief } from "@/app/(app)/sabah/actions";

export type BriefItems = {
  mine: { id: number; title: string; due_at: string | null; note: boolean; late: boolean; from: string | null }[];
  given_late: { id: number; title: string; due_at: string | null; who: string | null }[];
  given_open: number;
};

/** Sabah listesi: "Okudum" denene kadar her sayfanın üstünde kalır. */
export default function MorningBrief({ id, items, full = false }: { id: number; items: BriefItems; full?: boolean }) {
  const mine = full ? items.mine : items.mine.slice(0, 6);
  return (
    <div className="mb-4 rounded-xl border-2 border-amber-300 bg-amber-50 p-4 shadow-sm">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold">☀️ Günaydın — bugün {items.mine.length} işin var</h2>
        <form action={ackBrief}><input type="hidden" name="id" value={id} />
          <button className="btn">✅ Okudum</button></form>
      </div>
      {mine.length ? (
        <ul className="space-y-1 text-sm">
          {mine.map((t) => (
            <li key={t.id} className="flex flex-wrap gap-x-2">
              <span>{t.late ? "🔴" : t.note ? "📝" : "📌"}</span>
              <span className="font-medium">{t.title}</span>
              {t.due_at && <span className={t.late ? "text-red-700" : "text-slate-500"}>{t.late ? "gecikti · " : ""}{dateTime(t.due_at)}</span>}
              {t.from && <span className="text-slate-500">· veren: {t.from}</span>}
            </li>
          ))}
        </ul>
      ) : <p className="text-sm text-slate-600">Açık işin yok.</p>}
      {!full && items.mine.length > mine.length && <Link href="/sabah" className="mt-1 inline-block text-sm text-blue-700 hover:underline">+{items.mine.length - mine.length} iş daha →</Link>}
      {items.given_late.length > 0 && (
        <div className="mt-3 border-t border-amber-200 pt-2 text-sm">
          <div className="font-semibold">⚠️ Ekipte geciken görevler</div>
          <ul className="mt-1 space-y-0.5">
            {items.given_late.map((t) => <li key={t.id}>• {t.who ?? "?"}: {t.title} <span className="text-red-700">({t.due_at ? dateTime(t.due_at) : ""})</span></li>)}
          </ul>
        </div>
      )}
      {items.given_open > 0 && <p className="mt-2 text-xs text-slate-500">Ekibe verdiğin açık görev: {items.given_open} · <Link href="/asistan" className="text-blue-700 hover:underline">Asistan</Link></p>}
    </div>
  );
}
