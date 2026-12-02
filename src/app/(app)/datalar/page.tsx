import Link from "next/link";
import { igUrl } from "@/lib/instagram";
import { ScoreBadge } from "@/components/ScoreBadge";
import { getMe, isStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { dateTime, num } from "@/lib/format";

const PAGE = 50;
type SP = Promise<Record<string, string | undefined>>;

export default async function DatalarPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const me = await getMe();
  const supabase = await createClient();
  const page = Math.max(1, Number(sp.page) || 1);
  const showPassive = sp.pasif === "1";

  const [{ data: sellers }, { data: lookups }] = await Promise.all([
    supabase.from("profiles").select("id, full_name").eq("role", "satisci").eq("is_active", true).order("full_name"),
    supabase.from("lookups").select("id, category, label").in("category", ["data_type", "contact_status"]).eq("is_active", true).order("sort_order"),
  ]);
  const types = (lookups ?? []).filter((l) => l.category === "data_type");
  const statuses = (lookups ?? []).filter((l) => l.category === "contact_status");

  let q = supabase.from("v_customer_list").select("*", { count: "exact" }).eq("is_active", !showPassive);
  if (sp.satisci) q = q.eq("assigned_to", sp.satisci);
  if (sp.durum) q = q.eq("status_id", sp.durum);
  if (sp.tip) q = q.eq("data_type_id", sp.tip);
  if (sp.bas) q = q.gte("applied_at", `${sp.bas}T00:00:00+03:00`);
  if (sp.bit) q = q.lte("applied_at", `${sp.bit}T23:59:59+03:00`);
  if (sp.q) {
    const term = sp.q.replace(/[,()*%]/g, " ").trim();
    // Ad, telefon ve tüm görüşme notlarında; Türkçe büyük/küçük harf farkı gözetmeden (ARALIK = Aralık)
    if (term) {
      const { data: ids } = await supabase.rpc("search_customer_ids", { p_term: term });
      const list = ((ids as number[] | null) ?? []).slice(0, 1200); // URL uzunluğu sınırı
      q = q.in("id", list.length ? list : [-1]);
    }
  }
  // varsayılan: en son atanan / başvuran en üstte
  const sort = sp.sirala === "islem" ? "last_action_at" : sp.sirala === "puan" ? "ai_score" : sp.sirala === "basvuru" ? "applied_at" : "sort_at";
  q = q.order(sort, { ascending: false, nullsFirst: false }).order("id", { ascending: false })
       .range((page - 1) * PAGE, page * PAGE - 1);
  const { data: rows, count, error } = await q;

  const pages = Math.max(1, Math.ceil((count ?? 0) / PAGE));
  const link = (patch: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    Object.entries({ ...sp, ...patch }).forEach(([k, v]) => v && p.set(k, v));
    return `/datalar?${p.toString()}`;
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-bold">Datalar</h1>
        {isStaff(me.role) && (
          <div className="flex gap-2">
            <Link href="/datalar/yeni" className="btn">+ Yeni Data</Link>
            <Link href="/aktarim" className="btn-light">Excel Toplu Aktarım</Link>
          </div>
        )}
      </div>

      {isStaff(me.role) && (
        <div className="flex flex-wrap gap-2">
          <Link href={link({ satisci: undefined, page: undefined })}
                className={`rounded-full px-3 py-1 text-sm ring-1 ring-slate-200 ${!sp.satisci ? "bg-slate-900 text-white" : "bg-white"}`}>Tüm Satışçılar</Link>
          {(sellers ?? []).map((s) => (
            <Link key={s.id} href={link({ satisci: s.id, page: undefined })}
                  className={`rounded-full px-3 py-1 text-sm ring-1 ring-slate-200 ${sp.satisci === s.id ? "bg-slate-900 text-white" : "bg-white"}`}>{s.full_name}</Link>
          ))}
        </div>
      )}

      <form className="card grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-8" action="/datalar">
        {sp.satisci && <input type="hidden" name="satisci" value={sp.satisci} />}
        <div className="col-span-2"><label className="label">Ara</label>
          <input name="q" defaultValue={sp.q} placeholder="İsim, telefon, not" className="input" /></div>
        <div><label className="label">Durum</label>
          <select name="durum" defaultValue={sp.durum ?? ""} className="input"><option value="">Tümü</option>
            {statuses.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></div>
        <div><label className="label">Data tipi</label>
          <select name="tip" defaultValue={sp.tip ?? ""} className="input"><option value="">Tümü</option>
            {types.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></div>
        <div><label className="label">Başvuru başlangıç</label><input type="date" name="bas" defaultValue={sp.bas} className="input" /></div>
        <div><label className="label">Başvuru bitiş</label><input type="date" name="bit" defaultValue={sp.bit} className="input" /></div>
        <div><label className="label">Sırala</label>
          <select name="sirala" defaultValue={sp.sirala ?? ""} className="input">
            <option value="">En son gelen (atanma)</option><option value="basvuru">Başvuru tarihi</option><option value="islem">Son işlem</option>{me.role !== "satisci" && <option value="puan">🤖 Yapay zekâ puanı</option>}</select></div>
        <div className="flex items-end gap-2">
          <button className="btn flex-1">Filtrele</button>
          <Link href="/datalar" className="btn-light">Temizle</Link>
        </div>
      </form>

      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-slate-600">
        <span><b>{num(count)}</b> data listeleniyor. Son 30 günde başvurup henüz not girilmemiş olanlar üstte ve sarı.</span>
        <Link href={link({ pasif: showPassive ? undefined : "1", page: undefined })} className="underline">
          {showPassive ? "Aktif dataları göster" : "Pasife alınanları göster"}
        </Link>
      </div>

      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">Liste yüklenemedi: {error.message}</p>}

      <p className="flex flex-wrap gap-3 text-xs text-slate-500">
        <span><span className="mr-1 inline-block h-3 w-3 rounded-sm border-l-4 border-emerald-500 bg-emerald-50 align-middle" />Bugün gelen, henüz aranmamış</span>
        <span><span className="mr-1 inline-block h-3 w-3 rounded-sm bg-amber-50 ring-1 ring-amber-200 align-middle" />Son 30 günde gelen, henüz aranmamış</span>
      </p>
      <div className="card overflow-x-auto p-0">
        <table className="w-full">
          <thead className="bg-slate-50">
            <tr>
              {me.role !== "satisci" && <th className="th">Puan</th>}<th className="th">İsim</th><th className="th">Telefon</th><th className="th">Başvuru</th>
              <th className="th">Data Tipi</th><th className="th">Sektör</th>
              {isStaff(me.role) && <th className="th">Satışçı</th>}
              <th className="th">Görüşme Notu</th><th className="th">Durum</th><th className="th">Son İşlem</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {(rows ?? []).map((r) => {
              const istDay = (v?: string | null) => (v ? new Date(v).toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" }) : "");
              const todayIst = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });
              // Yeşil: bugün gelen ve geldikten sonra henüz aranmamış / not girilmemiş
              const isToday = istDay(r.sort_at) === todayIst && (!r.first_touch_at || r.first_touch_at < r.sort_at);
              return (
              <tr key={r.id} className={isToday ? "border-l-4 border-emerald-500 bg-emerald-50" : r.is_priority ? "bg-amber-50" : "hover:bg-slate-50"}>
                {me.role !== "satisci" && <td className="td"><ScoreBadge score={r.ai_score} label={r.ai_label} /></td>}
                <td className="td"><Link href={`/datalar/${r.id}`} className="font-medium text-blue-700 hover:underline">{r.full_name}</Link>
                  {r.instagram && <a href={igUrl(r.instagram)} target="_blank" rel="noreferrer" title={`@${r.instagram}`} className="ml-1 text-xs text-pink-600 hover:underline">📸</a>}
                  {isToday && <span className="ml-1 whitespace-nowrap rounded-full bg-emerald-600 px-1.5 py-0.5 text-[10px] font-bold text-white">🆕 BUGÜN · ARANMADI</span>}</td>
                <td className="td whitespace-nowrap">{r.phone}</td>
                <td className="td whitespace-nowrap">{dateTime(r.applied_at)}</td>
                <td className="td"><span className="pill">{r.data_type ?? "-"}</span></td>
                <td className="td max-w-40 truncate" title={r.sector ?? ""}>{r.sector ?? "-"}</td>
                {isStaff(me.role) && <td className="td whitespace-nowrap">{r.seller_name ?? <span className="text-red-600">Atanmamış</span>}</td>}
                <td className="td max-w-72"><div className="line-clamp-2" title={r.last_note ?? ""}>{r.last_note ?? "-"}</div></td>
                <td className="td"><span className={`pill ${r.status_is_won ? "bg-green-100 text-green-800" : ""}`}>{r.status ?? "-"}</span></td>
                <td className="td whitespace-nowrap">{dateTime(r.last_action_at)}</td>
              </tr>
              );
            })}
            {rows?.length === 0 && <tr><td className="td py-8 text-center text-slate-500" colSpan={10}>Kayıt bulunamadı.</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="flex items-center justify-center gap-2 text-sm">
        {page > 1 && <Link className="btn-light" href={link({ page: String(page - 1) })}>← Önceki</Link>}
        <span>Sayfa {page} / {pages}</span>
        {page < pages && <Link className="btn-light" href={link({ page: String(page + 1) })}>Sonraki →</Link>}
      </div>
    </div>
  );
}
