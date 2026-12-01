import Link from "next/link";
import PrimCard, { type Mine, type Next } from "@/components/PrimCard";
import HomeFun, { type Fun } from "@/components/HomeFun";
import { getMe, isStaff, can } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { monthStartIst, num, tl, todayIst } from "@/lib/format";
import { loadCommissions } from "@/lib/commission";

function Stat({ label, value, sub, accent }: { label: string; value: string; sub?: string; accent?: boolean }) {
  return (
    <div className={`card ${accent ? "border-l-4 border-amber-500" : ""}`}>
      <div className="text-sm text-slate-500">{label}</div>
      <div className="mt-1 text-2xl font-bold">{value}</div>
      {sub && <div className="mt-1 text-xs text-slate-500">{sub}</div>}
    </div>
  );
}

export default async function PanelPage() {
  const me = await getMe();
  const supabase = await createClient();
  const monthStart = monthStartIst();

  const [total, active, monthSales, ads, summary] = await Promise.all([
    supabase.from("customers").select("id", { count: "exact", head: true }).eq("is_active", true),
    supabase.from("v_customer_list").select("id", { count: "exact", head: true })
      .eq("is_active", true).or("status_is_won.is.null,status_is_won.eq.false"),
    supabase.from("sales").select("amount, net_amount").eq("is_active", true).gte("order_date", monthStart),
    supabase.from("ad_clients").select("monthly_fee, is_admin_private, started_at, ended_at").eq("is_active", true).eq("status", "devam"),
    supabase.from("v_seller_summary").select("*").eq("user_active", true).order("month_revenue", { ascending: false }),
  ]);

  const salesCount = monthSales.data?.length ?? 0;
  const salesSum = (monthSales.data ?? []).reduce((s, r) => s + Number(r.amount), 0);
  const netSum = (monthSales.data ?? []).reduce((s, r) => s + Number(r.net_amount ?? r.amount), 0);
  // Bu ay içinde aktif olan reklam kayıtları (eski paneldeki hesapla aynı)
  const today = todayIst();
  const adRows = (ads.data ?? []).filter((a) =>
    (!a.started_at || a.started_at <= today) && (!a.ended_at || a.ended_at >= monthStart));
  const adPublic = adRows.filter((a) => !a.is_admin_private);
  const adPrivate = adRows.filter((a) => a.is_admin_private);
  const adContract = adPublic.reduce((s, r) => s + Number(r.monthly_fee), 0);
  // Bu ay gerçekten tahsil edilen reklam yönetimi: bu ay yüklenen reklam dekontları (yoksayılanlar hariç)
  const { data: adRcp } = me.role === "admin"
    ? await supabase.from("payment_receipts").select("declared_amount, check_status")
        .eq("kind", "reklam").gte("created_at", `${monthStart}T00:00:00+03:00`).or("check_status.is.null,check_status.neq.yoksayildi")
    : { data: [] as { declared_amount: number; check_status: string }[] };
  const adSum = (adRcp ?? []).reduce((s, r) => s + Number(r.declared_amount ?? 0), 0);
  const adIssues = (adRcp ?? []).filter((r) => r.check_status !== "uygun").length;
  const adPrivSum = adPrivate.reduce((s, r) => s + Number(r.monthly_fee), 0);
  const sellers = (summary.data ?? []).filter((s) => isStaff(me.role) || s.seller_id === me.id)
    .filter((s) => s.seller_id === me.id || Number(s.active_data) > 0 || Number(s.month_sales) > 0); // verisi olmayanlar listelenmez
  const manager = me.role === "admin" || me.role === "yonetici";
  const seeNet = can(me, "net");
  const goals = manager ? new Map(((await supabase.from("seller_goals").select("user_id, amount").eq("month", monthStart)).data ?? []).map((g) => [g.user_id, Number(g.amount)])) : null;
  const prim = manager && can(me, "prim") ? new Map((await loadCommissions(todayIst().slice(0, 7))).rows.map((r) => [r.seller_id, r])) : null;
  const todayCount = me.role === "satisci" ? (((await supabase.rpc("my_day", { p_user: me.id })).data ?? []) as { kind: string }[]) : null;
  const mine = me.role === "satisci" ? ((await supabase.rpc("my_commission", { p_month: monthStart })).data as Mine[] | null)?.[0] ?? null : null;
  const primNext = mine ? ((await supabase.rpc("my_prim_next")).data as Next) : null;
  const fun = (await supabase.rpc("home_fun")).data as Fun | null;

  return (
    <div className="space-y-6">
      <HomeFun fun={fun} name={me.full_name} seller={me.role === "satisci"} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-bold">{isStaff(me.role) ? "Genel Panel" : "Panelim"}</h1>
        {manager && <div className="flex gap-2"><a href="/ozet" className="btn-light">☀️ Günün özeti</a><a href="/ekran" target="_blank" className="btn-light">📺 Ofis ekranı</a></div>}
      </div>

      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-6">
        <Stat label="Toplam Data" value={num(total.count)} sub="Pasife alınanlar hariç" />
        <Stat label="Aktif Data" value={num(active.count)} sub="Satışa dönmemiş" />
        <Stat label="Bu Ay Satış" value={num(salesCount)} />
        <Stat label="Bu Ay Satış Cirosu" value={tl(salesSum)} />
        {seeNet && <Stat label="Bu Ay Bize Kalan" value={tl(netSum)} sub={salesSum ? `Kesinti: ${tl(salesSum - netSum)}` : undefined} />}
        {me.role === "admin" && <Stat label="Bu Ay Reklam Yönetimi" value={tl(adSum)} sub={`${(adRcp ?? []).length} dekont${adIssues ? ` · ${adIssues} kontrol bekliyor` : ""}${adContract ? ` · sözleşme ${tl(adContract)}` : ""}`} />}
        {me.role === "admin" && (
          <Stat label="Bize Kalan + Reklam" value={tl(netSum + adSum)} sub={`Brüt satış + reklam: ${tl(salesSum + adSum)}`} />
        )}
        {me.role === "admin" && (
          <Stat label="Admin Özel Reklam" value={tl(adPrivSum)} sub={`${adPrivate.length} kayıt / genel toplama dahil değil`} accent />
        )}
      </div>

      {todayCount && (
        <Link href="/bugun" className={`card flex items-center justify-between border-l-4 ${todayCount.some((t) => t.kind === "yeni") ? "border-red-500" : "border-blue-500"} hover:bg-slate-50`}>
          <div>
            <div className="text-lg font-semibold">📋 Bugün {todayCount.length} iş var</div>
            <div className="text-sm text-slate-600">
              {["yeni", "cevapsiz", "toplanti", "beklenen", "gecikmis", "takip"].map((k) => {
                const n = todayCount.filter((t) => t.kind === k).length;
                const label = { yeni: "yeni data", cevapsiz: "geri dönülecek", toplanti: "toplantı", beklenen: "beklenen satış", gecikmis: "gecikmiş takip", takip: "bugün aranacak" }[k];
                return n ? <span key={k} className="mr-3">{n} {label}</span> : null;
              })}
            </div>
          </div>
          <span className="text-blue-700">Listeye git →</span>
        </Link>
      )}

      {mine && <PrimCard mine={mine} next={primNext} name={(me.full_name ?? "").split(" ")[0]} />}

      <div className="card overflow-x-auto">
        <h2 className="mb-3 text-lg font-semibold">{isStaff(me.role) ? "Satışçı Genel Özeti" : "Özetim"}</h2>
        <table className="w-full">
          <thead className="bg-slate-50">
            <tr>
              <th className="th">Satışçı</th><th className="th">Elindeki Data</th>
              <th className="th">Bu Ay Satış</th><th className="th">Bu Ay Ciro</th>{goals && <th className="th">Kendi Hedefi</th>}
              <th className="th">Toplam Satış</th><th className="th">Toplam Ciro</th>
              {prim && <th className="th">Bu Ay Prim</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {sellers.map((s) => (
              <tr key={s.seller_id}>
                <td className="td font-medium">{s.seller_name}</td>
                <td className="td">{num(s.active_data)}</td>
                <td className="td">{num(s.month_sales)}</td>
                <td className="td">{tl(s.month_revenue)}</td>
                {goals && <td className="td whitespace-nowrap">{goals.get(s.seller_id) ? <><b>%{Math.round(Number(s.month_revenue) * 100 / goals.get(s.seller_id)!)}</b> <span className="text-xs text-slate-500">/ {tl(goals.get(s.seller_id)!)}</span></> : <span className="text-slate-400">—</span>}</td>}
                <td className="td">{num(s.total_sales)}</td>
                <td className="td">{tl(s.total_revenue)}</td>
                {prim && (() => { const c = prim.get(s.seller_id); return (
                  <td className="td whitespace-nowrap font-semibold text-green-700">
                    {c ? <Link href={`/primler?satisci=${s.seller_id}`} className="hover:underline">{tl(Number(c.monthly_commission) + Number(c.daily_commission))}</Link> : "-"}
                  </td>); })()}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
