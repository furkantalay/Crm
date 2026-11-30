import { getMe } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { dateTime } from "@/lib/format";
import AutoRefresh from "@/components/AutoRefresh";
import CheerBar from "./CheerBar";
import Avatar from "@/components/Avatar";
import { badgeText } from "@/lib/badges";

type Row = {
  sale_id: number; seller_id: string; seller_name: string; avatar_url: string | null; color: string | null; badges: string[]; products: string | null; sold_at: string; order_date: string;
  cheers: Record<string, number>; messages: { who: string; text: string; at: string }[]; my_emojis: string[];
};

const first = (n: string) => n.split(" ")[0].toLocaleLowerCase("tr-TR").replace(/^./, (c) => c.toLocaleUpperCase("tr-TR"));

export default async function SalesWallPage({ searchParams }: { searchParams: Promise<{ s?: string }> }) {
  const me = await getMe();
  const sp = await searchParams;
  const supabase = await createClient();
  const { data } = await supabase.rpc("sales_wall", { p_days: 7 });
  const rows = (data ?? []) as Row[];
  const focus = Number(sp.s) || null;
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });
  const todayCount = rows.filter((r) => r.order_date === today).length;

  return (
    <div className="space-y-4">
      <AutoRefresh seconds={30} />
      <h1 className="text-3xl font-bold">🎉 Satış Duvarı</h1>
      <p className="text-sm text-slate-600">
        Ekipten biri satış yaptığında burada görünür ve herkese bildirim gider. Arkadaşını bir dokunuşla tebrik et 👏
        {todayCount > 0 && <> · Bugün ekip <b>{todayCount}</b> satış yaptı.</>}
      </p>
      {!rows.length && <div className="card text-sm text-slate-500">Son 7 günde satış yok. İlk satış senden gelsin! 💪</div>}
      <div className="space-y-3">
        {rows.map((r) => {
          const own = r.seller_id === me.id;
          return (
            <div key={r.sale_id} id={`s${r.sale_id}`}
              className={`card space-y-2 ${focus === r.sale_id ? "ring-2 ring-fuchsia-400" : ""} ${r.order_date === today ? "border-l-8 border-fuchsia-400" : ""}`}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div className="flex items-center gap-3">
                  <Avatar name={r.seller_name} url={r.avatar_url} color={r.color} size={44} />
                  <div className="text-lg font-semibold">🔔 {first(r.seller_name)} satış yaptı!{own && <span className="ml-2 text-sm text-fuchsia-700">(sen)</span>}</div>
                </div>
                <div className="text-xs text-slate-500">{dateTime(r.sold_at)}</div>
              </div>
              {r.products && <div className="text-sm text-slate-700">🎓 {r.products}</div>}
              {r.badges?.length > 0 && <div className="flex flex-wrap gap-1">{r.badges.map((b) => <span key={b} className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">{badgeText(b)}</span>)}</div>}
              {r.messages.length > 0 && (
                <ul className="space-y-1 rounded bg-slate-50 p-2 text-sm">
                  {r.messages.map((m, i) => <li key={i}><b>{first(m.who)}:</b> {m.text}</li>)}
                </ul>
              )}
              {me.role !== "analist" && <CheerBar saleId={r.sale_id} counts={r.cheers ?? {}} mine={r.my_emojis ?? []} own={own} />}
            </div>
          );
        })}
      </div>
    </div>
  );
}
