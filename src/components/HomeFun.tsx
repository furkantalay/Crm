import Link from "next/link";
import Avatar from "@/components/Avatar";
import { BADGE, MVP_LABEL, firstName } from "@/lib/badges";
import { tl } from "@/lib/format";

export type Fun = {
  goal: { month: string; pct: number; target: number | null; total: number | null } | null;
  streak: number | null;
  my_goal?: { target: number; total: number; pct: number } | null;
  badges: Record<string, number>;
  recent_badges: { badge: string; note: string | null; at: string }[];
  mvp: { cat: string; name: string; avatar: string | null; color: string | null; value: number; week: string }[];
};

const MONTHS = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const hello = () => {
  const h = Number(new Date().toLocaleString("en-GB", { hour: "2-digit", hour12: false, timeZone: "Europe/Istanbul" }));
  return h < 12 ? "Günaydın" : h < 18 ? "İyi çalışmalar" : "İyi akşamlar";
};

/** Ana ekranın coşkulu üst kısmı: selam, ekip hedefi, seri, rozetler, haftanın yıldızları. */
export default function HomeFun({ fun, name, seller }: { fun: Fun | null; name: string; seller: boolean }) {
  if (!fun) return null;
  const g = fun.goal;
  const pct = g ? Math.min(100, Number(g.pct)) : 0;
  const month = g ? MONTHS[Number(g.month.slice(5, 7)) - 1] : "";
  const streak = fun.streak ?? 0;
  return (
    <div className="space-y-4">
      <div className="overflow-hidden rounded-2xl bg-gradient-to-r from-fuchsia-600 via-rose-500 to-amber-400 p-5 text-white shadow-lg">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-2xl font-black">{hello()}, {firstName(name)}! {seller ? "🚀" : "👋"}</div>
            {seller && <div className="mt-1 text-white/90">{streak > 0 ? `🔥 ${streak} gündür her gün satış yapıyorsun, seriyi bozma!` : "Bugün ilk satışınla serini başlat 🔥"}</div>}
          </div>
          {seller && streak > 0 && (
            <div className="rounded-2xl bg-white/20 px-4 py-2 text-center backdrop-blur">
              <div className="text-3xl font-black">🔥 {streak}</div><div className="text-xs">günlük seri</div>
            </div>
          )}
        </div>
        {fun.my_goal && (() => {
          const mg = fun.my_goal; const mp = Math.min(100, Number(mg.pct));
          return (
            <div className="mt-4">
              <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2 text-sm font-semibold">
                <span>⭐ Senin {month || "bu ay"} hedefin: {tl(mg.target)}</span>
                <span className="text-lg">%{Number(mg.pct).toLocaleString("tr-TR")} · {tl(mg.total)}</span>
              </div>
              <div className="h-4 overflow-hidden rounded-full bg-white/25">
                <div className="h-full rounded-full bg-yellow-200 transition-all" style={{ width: `${mp}%` }} />
              </div>
              <div className="mt-1 text-xs text-white/80">{mg.total >= mg.target ? "Hedefini tamamladın, şimdi rekor zamanı! 🏆" : `Hedefine ${tl(mg.target - mg.total)} kaldı`}</div>
            </div>
          );
        })()}
        {g && (
          <div className="mt-4">
            <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2 text-sm font-semibold">
              <span>🎯 {month} ekip hedefi{g.target ? `: ${tl(g.target)}` : ""}</span>
              <span className="text-lg">%{Number(g.pct).toLocaleString("tr-TR")}{g.total != null ? ` · ${tl(g.total)}` : ""}</span>
            </div>
            <div className="relative h-5 overflow-hidden rounded-full bg-white/25">
              <div className="h-full rounded-full bg-white shadow-[0_0_20px_rgba(255,255,255,.8)] transition-all" style={{ width: `${pct}%` }} />
              {[50, 75].map((m) => <div key={m} className="absolute top-0 h-full w-0.5 bg-white/70" style={{ left: `${m}%` }} />)}
            </div>
            <div className="mt-1 flex justify-between text-xs text-white/80"><span>Hep beraber 💪</span><span>%50 · %75 · %100&apos;de kutlama 🎉</span></div>
          </div>
        )}
      </div>

      {(seller || fun.mvp.length > 0) && (
        <div className="grid gap-4 md:grid-cols-2">
          {seller && (
            <div className="card">
              <h2 className="mb-2 font-semibold">🏅 Rozetlerim</h2>
              <div className="flex flex-wrap gap-2">
                {Object.entries(BADGE).map(([k, b]) => {
                  const n = fun.badges[k] ?? 0;
                  return (
                    <div key={k} className={`rounded-xl px-3 py-2 text-center text-sm ${n ? "bg-amber-50 ring-1 ring-amber-300" : "bg-slate-50 opacity-50"}`} title={b.label}>
                      <div className="text-2xl">{b.icon}</div><div className="text-xs">{b.label}</div><div className="font-bold">{n}×</div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
          {fun.mvp.length > 0 && (
            <div className="card">
              <h2 className="mb-2 font-semibold">🏆 Geçen haftanın yıldızları</h2>
              <ul className="space-y-1.5 text-sm">
                {fun.mvp.map((m) => (
                  <li key={m.cat} className="flex items-center gap-2">
                    <Avatar name={m.name} url={m.avatar} color={m.color} size={28} />
                    <span className="text-slate-500">{MVP_LABEL[m.cat] ?? m.cat}</span><b className="ml-auto">{firstName(m.name)}</b>
                  </li>
                ))}
              </ul>
              <Link href="/satis-duvari" className="mt-2 inline-block text-xs text-blue-700 hover:underline">Satış Duvarı →</Link>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
