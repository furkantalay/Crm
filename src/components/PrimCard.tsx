import { tl } from "@/lib/format";

export type Mine = {
  total: number | null; sale_count: number | null; tier_kind: string | null; tier_value: number | null; monthly_commission: number | null;
  daily_commission: number | null; daily_bonus_days: number | null; next_tier_min: number | null; to_next_tier: number | null;
  today_total: number | null; today_commission: number | null; next_daily_min: number | null;
};
export type Next = {
  month_total: number; today_total: number; next_month_min: number | null; next_month_prim: number | null; next_month_kind: string | null;
  next_month_value: number | null; next_day_min: number | null; next_day_prim: number | null; first_month_min: number | null;
  work_days_left: number; sale_days_30: number;
} | null;

const n = (v: unknown) => Number(v ?? 0);

function Bar({ value, max, color }: { value: number; max: number; color: string }) {
  const pct = max > 0 ? Math.min(100, Math.round((100 * value) / max)) : 100;
  return (
    <div className="relative h-5 w-full overflow-hidden rounded-full bg-white/60 ring-1 ring-black/5">
      <div className={`h-full rounded-full ${color} transition-all`} style={{ width: `${pct}%` }} />
      <span className="absolute inset-0 flex items-center justify-center text-xs font-bold text-slate-800">%{pct}</span>
    </div>
  );
}

/** Satışçının prim kartı: kazanılan prim, sonraki kademe ve günlük hedef. */
export default function PrimCard({ mine, next, name }: { mine: Mine; next: Next; name: string }) {
  const nice = name ? name.toLocaleLowerCase("tr").replace(/^./, (c) => c.toLocaleUpperCase("tr")) : "";
  const month = n(mine.total);
  const earned = n(mine.monthly_commission) + n(mine.daily_commission);
  const today = n(mine.today_total);
  const nm = next?.next_month_min != null ? n(next.next_month_min) : null;
  const toM = nm != null ? Math.max(0, nm - month) : null;
  const perDay = toM != null && next?.work_days_left ? Math.ceil(toM / Math.max(1, next.work_days_left)) : null;
  const nd = next?.next_day_min != null ? n(next.next_day_min) : null;
  const toD = nd != null ? Math.max(0, nd - today) : null;
  const pct = nm ? month / nm : 1;
  const cheer = nm == null ? "👑 En üst kademedesin, efsanesin!"
    : pct >= 0.85 ? "🔥 Kademe kapıda! Bir satış daha ve oradasın."
    : pct >= 0.5 ? "💪 Yarıyı geçtin, tempo çok iyi!"
    : month > 0 ? "🚀 Güzel başlangıç, her arama seni kademeye yaklaştırıyor."
    : "☀️ Ayın ilk satışı seni bekliyor, hadi başlayalım!";

  return (
    <div className="overflow-hidden rounded-2xl bg-gradient-to-br from-emerald-400 via-teal-400 to-sky-500 p-[3px] shadow-lg">
      <div className="rounded-[14px] bg-gradient-to-br from-emerald-50 to-sky-50 p-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="text-sm font-semibold text-emerald-800">💰 {nice}, bu ay kazandığın prim</div>
            <div className="text-4xl font-black text-emerald-700">{tl(earned)}</div>
            <div className="text-sm text-slate-600">Aylık satışın <b>{tl(month)}</b> · {n(mine.sale_count)} satış
              {n(mine.daily_bonus_days) > 0 && <> · <b>{n(mine.daily_bonus_days)}</b> gün günlük prim aldın 🏅</>}</div>
          </div>
          <div className="rounded-xl bg-white/80 px-4 py-2 text-center shadow-sm">
            <div className="text-xs text-slate-500">Son 30 günde satış yaptığın gün</div>
            <div className="text-2xl font-black text-sky-700">{next?.sale_days_30 ?? 0} 🔥</div>
          </div>
        </div>

        <div className="mt-4 rounded-xl bg-white/70 p-4">
          <div className="mb-1 flex justify-between text-sm font-semibold">
            <span>🎯 Aylık kademe</span>
            <span className="text-slate-600">{nm != null ? `${tl(month)} / ${tl(nm)}` : "Zirvedesin"}</span>
          </div>
          <Bar value={month} max={nm ?? month} color="bg-gradient-to-r from-emerald-500 to-teal-500" />
          {toM != null && (
            <p className="mt-2 text-base">
              <b className="text-emerald-700">{tl(toM)}</b> daha satarsan aylık primin
              <b className="text-emerald-700"> {next?.next_month_kind === "percent" ? `%${n(next?.next_month_value)} kademeye çıkar (en az ${tl(next?.next_month_prim)})` : tl(next?.next_month_prim)}</b> olur.
              {perDay != null && <span className="text-slate-600"> Kalan {next?.work_days_left} iş gününde günde ortalama <b>{tl(perDay)}</b> yeter.</span>}
            </p>
          )}
        </div>

        <div className="mt-3 rounded-xl bg-white/70 p-4">
          <div className="mb-1 flex justify-between text-sm font-semibold">
            <span>📅 Bugün</span>
            <span className="text-slate-600">{nd != null ? `${tl(today)} / ${tl(nd)}` : tl(today)}</span>
          </div>
          <Bar value={today} max={nd ?? Math.max(today, 1)} color="bg-gradient-to-r from-amber-400 to-orange-500" />
          <p className="mt-2 text-base">
            {n(mine.today_commission) > 0 && <>Bugün <b className="text-orange-600">{tl(mine.today_commission)}</b> günlük prim kazandın! </>}
            {toD != null ? <><b className="text-orange-600">{tl(toD)}</b> daha satarsan bugün <b className="text-orange-600">+{tl(next?.next_day_prim)}</b> günlük prim.</>
              : <>Bugünün en yüksek günlük primini aldın 🏆</>}
          </p>
        </div>

        <p className="mt-3 text-lg font-bold text-slate-800">{cheer}</p>
        <p className="mt-1 text-xs text-slate-500">Tahminidir; iade, iptal ve düzeltmelerle ay sonunda değişebilir.</p>
      </div>
    </div>
  );
}
