import Link from "next/link";
import { dateTime } from "@/lib/format";
import { ackBrief, confirmFromBrief, tickTask } from "@/app/(app)/sabah/actions";

export type BriefItems = {
  mine: { id: number; title: string; due_at: string | null; note: boolean; late: boolean; from: string | null }[];
  given_late: { id: number; title: string; due_at: string | null; who: string | null; last?: string | null; last_at?: string | null }[];
  replies?: { id: number; title: string; who: string | null; last: string | null; last_at: string | null }[];
  given_open: number;
  to_confirm?: { id: number; title: string; done_at: string | null; who: string | null; note?: string | null }[];
};

/** Sabah listesi: işler tek tek tiklenir; "Okudum" denene kadar her sayfanın üstünde kalır. */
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
            <li key={t.id} className="flex flex-wrap items-center gap-x-2">
              <form action={tickTask}><input type="hidden" name="id" value={t.id} />
                <button title="Yapıldı (tikle)" className="h-5 w-5 rounded border-2 border-slate-400 bg-white text-xs leading-none hover:border-green-600 hover:bg-green-50">✓</button></form>
              <span>{t.late ? "🔴" : t.note ? "📝" : "📌"}</span>
              <span className="font-medium">{t.title}</span>
              {t.due_at && <span className={t.late ? "text-red-700" : "text-slate-500"}>{t.late ? "gecikti · " : ""}{dateTime(t.due_at)}</span>}
              {t.from && <span className="text-slate-500">· veren: {t.from}</span>}
            </li>
          ))}
        </ul>
      ) : <p className="text-sm text-slate-600">Açık işin yok.</p>}
      {!full && items.mine.length > mine.length && <Link href="/sabah" className="mt-1 inline-block text-sm text-blue-700 hover:underline">+{items.mine.length - mine.length} iş daha →</Link>}
      {!!items.to_confirm?.length && (
        <div className="mt-3 border-t border-amber-200 pt-2 text-sm">
          <div className="font-semibold">☑️ Tiklenen görevler — teyit bekliyor</div>
          <ul className="mt-1 space-y-1">
            {items.to_confirm.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center gap-2">
                <span>• {t.who ?? "?"}: {t.title}</span>
                {t.note && <span className="w-full pl-3 text-slate-700">💬 {t.note}</span>}
                <form action={confirmFromBrief}><input type="hidden" name="id" value={t.id} /><input type="hidden" name="ok" value="1" />
                  <button className="rounded bg-green-600 px-2 py-0.5 text-xs text-white">✔️ Teyit</button></form>
                <form action={confirmFromBrief}><input type="hidden" name="id" value={t.id} /><input type="hidden" name="ok" value="0" />
                  <button className="rounded bg-slate-200 px-2 py-0.5 text-xs">↩️ Yapılmamış</button></form>
              </li>
            ))}
          </ul>
        </div>
      )}
      {items.given_late.length > 0 && (
        <div className="mt-3 border-t border-amber-200 pt-2 text-sm">
          <div className="font-semibold">⚠️ Ekipte geciken görevler</div>
          <ul className="mt-1 space-y-0.5">
            {items.given_late.map((t) => (
              <li key={t.id}>• {t.who ?? "?"}: {t.title} <span className="text-red-700">({t.due_at ? dateTime(t.due_at) : ""})</span>
                {t.last && <div className="pl-3 text-slate-700">💬 {t.last_at ? <span className="text-xs text-slate-500">{dateTime(t.last_at)} </span> : null}{t.last}</div>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {!!items.replies?.length && (
        <div className="mt-3 border-t border-amber-200 pt-2 text-sm">
          <div className="font-semibold">💬 Ekipten gelen cevaplar (son 24 saat)</div>
          <ul className="mt-1 space-y-0.5">
            {items.replies.map((t) => (
              <li key={t.id}>• {t.who ?? "?"}: {t.title}
                <div className="pl-3 text-slate-700">💬 {t.last_at ? <span className="text-xs text-slate-500">{dateTime(t.last_at)} </span> : null}{t.last}</div>
              </li>
            ))}
          </ul>
        </div>
      )}
      {items.given_open > 0 && <p className="mt-2 text-xs text-slate-500">Ekibe verdiğin açık görev: {items.given_open} · <Link href="/asistan" className="text-blue-700 hover:underline">Asistan</Link></p>}
    </div>
  );
}
