import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { dateTime, tl } from "@/lib/format";

type Row = { campaign_id: string | null; campaign: string; leads: number; sales: number; revenue: number; last_lead: string | null };

export default async function KampanyalarPage({ searchParams }: { searchParams: Promise<{ gun?: string }> }) {
  await requireRole(["admin", "yonetici", "analist"]);
  const sp = await searchParams;
  const days = [7, 30, 90].includes(Number(sp.gun)) ? Number(sp.gun) : 30;
  const to = new Date();
  const from = new Date(Date.now() - (days - 1) * 864e5);
  const iso = (d: Date) => d.toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("campaign_report", { p_from: iso(from), p_to: iso(to) });
  const rows = (data ?? []) as Row[];
  const tot = rows.reduce((a, r) => ({ leads: a.leads + Number(r.leads), sales: a.sales + Number(r.sales), revenue: a.revenue + Number(r.revenue) }), { leads: 0, sales: 0, revenue: 0 });

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <div>
        <h1 className="text-3xl font-bold">📣 Kampanya → Satış</h1>
        <p className="text-slate-600">Web formundan gelen her başvurunun hangi Meta kampanyasından geldiği ve o kişinin sonradan satın alıp almadığı. Takip 1 Aralık 2026 13:30&apos;dan itibaren gelen başvurular için var; daha eski başvurularda kaynak bilgisi yok.</p>
        <div className="mt-2 flex gap-2 text-sm">
          {[7, 30, 90].map((d) => <a key={d} href={`?gun=${d}`} className={`rounded-full border px-3 py-1 ${d === days ? "bg-slate-900 text-white" : "hover:bg-slate-50"}`}>Son {d} gün</a>)}
        </div>
      </div>
      {error && <p className="text-red-600">{error.message}</p>}
      <div className="grid grid-cols-3 gap-3">
        <div className="card"><div className="text-xs text-slate-500">Kaynağı bilinen başvuru</div><div className="text-2xl font-bold">{tot.leads}</div></div>
        <div className="card"><div className="text-xs text-slate-500">Bunlardan satış</div><div className="text-2xl font-bold">{tot.sales}</div></div>
        <div className="card"><div className="text-xs text-slate-500">Ciro</div><div className="text-2xl font-bold">{tl(tot.revenue)}</div></div>
      </div>
      <div className="card overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs text-slate-500">
            <tr><th className="p-3">Kampanya</th><th className="p-3 text-right">Başvuru</th><th className="p-3 text-right">Satış</th><th className="p-3 text-right">Dönüşüm</th><th className="p-3 text-right">Ciro</th><th className="p-3">Son başvuru</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.campaign_id ?? "yok"} className="border-t">
                <td className="p-3"><div className="font-medium">{r.campaign}</div>{r.campaign_id && <div className="text-xs text-slate-400">{r.campaign_id}</div>}</td>
                <td className="p-3 text-right">{r.leads}</td>
                <td className="p-3 text-right">{r.sales}</td>
                <td className="p-3 text-right">{Number(r.leads) ? `%${Math.round((Number(r.sales) / Number(r.leads)) * 1000) / 10}` : "—"}</td>
                <td className="p-3 text-right">{tl(Number(r.revenue))}</td>
                <td className="p-3 text-xs text-slate-500">{r.last_lead ? dateTime(r.last_lead) : "—"}</td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={6} className="p-6 text-center text-slate-500">Bu dönemde kaynağı bilinen başvuru yok.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-slate-400">Satış, başvurudan sonraki tarihte aynı kişiye girilmiş satışlardır. Satış ekranında kişi doğru dataya bağlanmazsa burada görünmez.</p>
    </div>
  );
}
