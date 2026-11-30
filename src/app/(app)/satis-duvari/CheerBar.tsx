"use client";

import { useActionState, useOptimistic, useTransition } from "react";
import { cheer, cheerMessage } from "./actions";

const EMOJIS = ["👏", "🔥", "🎉", "💪", "🏆", "❤️"];
const QUICK = ["Tebrikler! 👏", "Helal olsun 🔥", "Devamı gelsin 💪", "Harikasın 🏆"];

export default function CheerBar({ saleId, counts, mine, own }: { saleId: number; counts: Record<string, number>; mine: string[]; own: boolean }) {
  const [pending, start] = useTransition();
  const [state, toggle] = useOptimistic({ counts, mine }, (s, e: string) => {
    const has = s.mine.includes(e);
    return { counts: { ...s.counts, [e]: Math.max(0, (s.counts[e] ?? 0) + (has ? -1 : 1)) }, mine: has ? s.mine.filter((x) => x !== e) : [...s.mine, e] };
  });
  const [msgState, sendMsg, sending] = useActionState(cheerMessage, null);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1">
        {EMOJIS.map((e) => {
          const n = state.counts[e] ?? 0;
          const on = state.mine.includes(e);
          return (
            <button key={e} type="button" disabled={pending}
              onClick={() => start(async () => { toggle(e); await cheer(saleId, e); })}
              className={`rounded-full border px-2 py-0.5 text-sm transition ${on ? "border-fuchsia-400 bg-fuchsia-50" : "border-slate-200 bg-white hover:bg-slate-50"}`}>
              {e}{n > 0 && <span className="ml-1 text-xs font-semibold">{n}</span>}
            </button>
          );
        })}
      </div>
      {!own && (
        <form action={sendMsg} className="flex flex-wrap items-center gap-1">
          <input type="hidden" name="sale_id" value={saleId} />
          {QUICK.map((q) => (
            <button key={q} name="message" value={q} className="rounded-full bg-slate-100 px-2 py-0.5 text-xs hover:bg-slate-200" disabled={sending}>{q}</button>
          ))}
          <input name="message" maxLength={200} placeholder="Kendi mesajın…" className="input h-7 w-40 px-2 py-0 text-xs" />
          <button className="btn h-7 px-2 py-0 text-xs" disabled={sending}>Gönder</button>
          {msgState?.ok && <span className="text-xs text-green-700">{msgState.ok}</span>}
          {msgState?.error && <span className="text-xs text-red-700">{msgState.error}</span>}
        </form>
      )}
    </div>
  );
}
