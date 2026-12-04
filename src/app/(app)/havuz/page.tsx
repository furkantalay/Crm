import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getLookups, getSellers } from "@/lib/data";
import { date } from "@/lib/format";
import ActionForm from "@/components/ActionForm";
import SelectAll from "@/components/SelectAll";
import { distributePool } from "./actions";

type SP = Promise<Record<string, string | undefined>>;
type Row = {
  id: number; full_name: string; city: string | null; sector: string | null; data_type: string | null; status: string | null;
  kaynak: string; onceki: string | null; applied_at: string | null; last_action_at: string | null; last_note: string | null;
  ai_score: number | null; total: number;
};
type Summary = { toplam: number; kaynak: Record<string, number>; yas: Record<string, number>; onceki: { ad: string; n: number }[] };

const KAYNAK: Record<string, string> = { instagram: "📸 INSTAGRAM", ayrilan: "Ayrılan satışçı", excel: "Excel arşivi", atanmamis: "Atanmamış (yeni gelenler)" };
const PAGE = 100;

export default async function PoolPage({ searchParams }: { searchParams: SP }) {
  await requireRole(["admin", "yonetici", "dataci", "analist"]);
  const sp = await searchParams;
  const page = Math.max(Number(sp.s) || 1, 1);
  const supabase = await createClient();
  const { data: lvToday } = await supabase.from("staff_leaves").select("user_id").eq("is_active", true).in("kind", ["izin", "rapor", "mazeret"])
    .lte("day_from", new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10)).gte("day_to", new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10));
  const onLeave = new Set(((lvToday ?? []) as { user_id: string }[]).map((l) => l.user_id));
  const filters = {
    p_source: sp.kaynak || null, p_owner: sp.onceki || null, p_type: sp.tip || null,
    p_from: sp.bas || null, p_to: sp.bit || null, p_q: sp.q || null, p_order: sp.sira || "yeni",
  };
  const [{ data }, { data: sum }, sellers, lk] = await Promise.all([
    supabase.rpc("havuz_list", { ...filters, p_limit: PAGE, p_offset: (page - 1) * PAGE }),
    supabase.rpc("havuz_summary"),
    getSellers(),
    getLookups(),
  ]);
  const rows = (data ?? []) as Row[];
  const s = (sum ?? { toplam: 0, kaynak: {}, yas: {}, onceki: [] }) as Summary;
  const total = rows[0]?.total ?? 0;
  const active = sellers.filter((p) => p.full_name.toUpperCase() !== "WEB" && !/emanet/i.test(p.full_name));
  const qs = (o: Record<string, string | number | undefined>) =>
    "?" + new URLSearchParams(Object.entries({ ...sp, ...o }).filter(([, v]) => v !== undefined && v !== "").map(([k, v]) => [k, String(v)])).toString();

  return (
    <div className="space-y-4">
      <h1 className="text-3xl font-bold">🗂️ Data havuzu</h1>
      <p className="text-sm text-slate-600">
        İşten ayrılan satışçılardaki, hiç atanmamış ve Excel arşivinden gelen, <b>satın almamış</b> datalar burada toplanır.
        Satış yapılmış eski müşteriler havuza girmez; onlar Sıcak liste ile ikinci satışa gider. Bir satışçı pasife alındığında
        satın almamış dataları kendiliğinden havuza düşer. Dağıtılan her dataya &ldquo;havuzdan atandı, önceki sahibi&rdquo; notu eklenir.
      </p>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <div className="card"><div className="text-sm text-slate-500">Havuzda</div><div className="text-2xl font-bold">{s.toplam.toLocaleString("tr-TR")}</div></div>
        {Object.entries(KAYNAK).map(([k, l]) => (
          <Link key={k} href={qs({ kaynak: k, s: undefined })} className="card hover:ring-2 hover:ring-blue-200">
            <div className="text-sm text-slate-500">{l}</div><div className="text-2xl font-bold">{(s.kaynak[k] ?? 0).toLocaleString("tr-TR")}</div>
          </Link>
        ))}
      </div>

      <form className="card flex flex-wrap items-end gap-3 text-sm" action="/havuz">
        <div><label className="label">Kaynak</label>
          <select name="kaynak" defaultValue={sp.kaynak ?? ""} className="input"><option value="">Hepsi</option>
            {Object.entries(KAYNAK).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
        <div><label className="label">Önceki sahip</label>
          <select name="onceki" defaultValue={sp.onceki ?? ""} className="input"><option value="">Hepsi</option>
            {s.onceki.map((o) => <option key={o.ad} value={o.ad}>{o.ad} ({o.n})</option>)}</select></div>
        <div><label className="label">Data tipi</label>
          <select name="tip" defaultValue={sp.tip ?? ""} className="input"><option value="">Hepsi</option>
            {lk.by("data_type").map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}</select></div>
        <div><label className="label">Başvuru (başlangıç)</label><input type="date" name="bas" defaultValue={sp.bas} className="input" /></div>
        <div><label className="label">Başvuru (bitiş)</label><input type="date" name="bit" defaultValue={sp.bit} className="input" /></div>
        <div><label className="label">Ara (ad, sektör, şehir)</label><input name="q" defaultValue={sp.q} className="input" /></div>
        <div><label className="label">Sıra</label>
          <select name="sira" defaultValue={sp.sira ?? "yeni"} className="input">
            <option value="yeni">En yeni başvuru</option><option value="puan">Yapay zekâ puanı</option><option value="eski">En eski başvuru</option></select></div>
        <button className="btn">Filtrele</button><Link href="/havuz" className="btn-light">Temizle</Link>
      </form>

      <ActionForm action={distributePool} submitLabel="Dağıt" className="space-y-3">
        {Object.entries({ kaynak: sp.kaynak, onceki: sp.onceki, tip: sp.tip, bas: sp.bas, bit: sp.bit, q: sp.q, sira: sp.sira })
          .map(([k, v]) => v ? <input key={k} type="hidden" name={k} value={v} /> : null)}
        <div className="card space-y-3 text-sm">
          <h2 className="text-lg font-semibold">Dağıt</h2>
          <p className="text-slate-600">
            Aşağıdan tek tek kişi işaretleyin ya da hiç işaretlemeden &ldquo;filtreye uyan ilk&rdquo; kutusuna sayı yazın
            (bu filtrede {Number(total).toLocaleString("tr-TR")} kişi var). Seçilen satışçılara sırayla eşit dağıtılır.
          </p>
          <div className="flex flex-wrap gap-3">
            {active.map((p) => (
              <label key={p.id} className={`flex items-center gap-1 ${onLeave.has(p.id) ? "text-slate-400" : ""}`}><input type="checkbox" name="seller" value={p.id} /> {p.full_name}{onLeave.has(p.id) && <span className="text-xs text-sky-700"> (izinli)</span>}</label>
            ))}
          </div>
          <div className="flex items-end gap-2">
            <div><label className="label">Filtreye uyan ilk (en çok 2.000)</label><input name="count" inputMode="numeric" placeholder="ör. 200" className="input w-40" /></div>
          </div>
          <div className="rounded-lg bg-amber-50 p-3">
            <p className="mb-2 text-slate-700">👤 &ldquo;Daha önce: …&rdquo; yazanlar daha önce o satışçıyla görüşmüş (aynı numara başka kayıtta onda ya da kartına o not yazmış). Seçip tek tıkla ona geri verebilirsiniz; satışçı seçmeniz gerekmez.</p>
            <button type="submit" name="mode" value="prev" className="rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-600">👤 Seçilenleri daha önce görüşene ver</button>
          </div>
        </div>

        <div className="card overflow-x-auto">
          {rows.length > 0 && (
            <div className="mb-2 text-sm">
              <SelectAll name="id" label="Bu sayfadakilerin tümünü seç" />
            </div>
          )}
          <table className="w-full text-left text-sm">
            <thead className="text-xs text-slate-500">
              <tr><th className="py-1">{rows.length > 0 && <SelectAll name="id" />}</th><th>Ad</th><th>Kaynak / önceki</th><th>Data tipi</th><th>Son durum</th><th>Başvuru</th><th>Son işlem</th><th>Puan</th><th>Son not</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t align-top">
                  <td className="py-1"><input type="checkbox" name="id" value={r.id} /></td>
                  <td><Link href={`/datalar/${r.id}`} className="font-medium text-blue-700 underline">{r.full_name}</Link>
                    <div className="text-xs text-slate-500">{[r.city, r.sector].filter(Boolean).join(" · ")}</div></td>
                  <td>{KAYNAK[r.kaynak] ?? r.kaynak}{r.onceki && <div className="text-xs text-slate-500">{r.onceki}</div>}</td>
                  <td>{r.data_type ?? "-"}</td>
                  <td>{r.status ?? "-"}</td>
                  <td>{r.applied_at ? date(r.applied_at) : "-"}</td>
                  <td>{r.last_action_at ? date(r.last_action_at) : "-"}</td>
                  <td>{r.ai_score ?? "-"}</td>
                  <td className="max-w-xs truncate text-xs text-slate-600" title={r.last_note ?? ""}>{r.last_note ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!rows.length && <p className="text-sm text-slate-500">Bu filtrede havuzda data yok.</p>}
        </div>
      </ActionForm>

      {total > PAGE && (
        <div className="flex items-center gap-3 text-sm">
          {page > 1 && <Link href={qs({ s: page - 1 })} className="btn-light">← Önceki</Link>}
          <span>Sayfa {page} / {Math.ceil(total / PAGE)}</span>
          {page * PAGE < total && <Link href={qs({ s: page + 1 })} className="btn-light">Sonraki →</Link>}
        </div>
      )}
    </div>
  );
}
