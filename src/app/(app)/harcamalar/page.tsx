import Link from "next/link";
import { requireExpenses } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import ActionForm from "@/components/ActionForm";
import { date, dateTime, tl, todayIst } from "@/lib/format";
import { addExpense, removeExpense, setExpenseAccess } from "./actions";

type Row = {
  id: number; kind: "gider" | "gelir"; amount: number; description: string; spent_on: string;
  created_at: string; created_by: string; creator: { full_name: string } | null;
  payment_method: string | null; card_name: string | null; category: string | null; prim_flag: boolean;
};

const PM: Record<string, string> = { nakit: "💵 Nakit", kart: "💳 Kart", havale: "🏦 Havale/EFT", diger: "Diğer" };
const CAT: Record<string, string> = { genel: "Genel gider", prim: "Personel primi / ödül", maas: "Maaş / avans", kira_fatura: "Kira / fatura", reklam: "Reklam", mutfak: "Ofis mutfak", diger: "Diğer" };

const MONTHS = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const shift = (ym: string, d: number) => {
  const [y, m] = ym.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1 + d, 1));
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, "0")}`;
};
const label = (ym: string) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;

export default async function ExpensesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const me = await requireExpenses();
  const sp = await searchParams;
  const today = todayIst();
  const thisMonth = today.slice(0, 7);
  const ay = /^\d{4}-\d{2}$/.test(sp.ay ?? "") ? sp.ay! : thisMonth;
  const isAdmin = me.role === "admin";
  const supabase = await createClient();

  const [{ data }, access, people, { data: cardRows }] = await Promise.all([
    supabase.from("company_expenses")
      .select("id, kind, amount, description, spent_on, created_at, created_by, payment_method, card_name, category, prim_flag, creator:profiles!created_by(full_name)")
      .eq("is_active", true).gte("spent_on", `${ay}-01`).lt("spent_on", `${shift(ay, 1)}-01`)
      .order("spent_on", { ascending: false }).order("id", { ascending: false }),
    isAdmin ? supabase.from("expense_access").select("user_id, user:profiles!user_id(full_name)") : Promise.resolve({ data: null }),
    isAdmin ? supabase.from("profiles").select("id, full_name, role").eq("is_active", true).neq("role", "admin").order("full_name") : Promise.resolve({ data: null }),
    supabase.from("company_expenses").select("card_name").eq("is_active", true).not("card_name", "is", null).order("id", { ascending: false }).limit(200),
  ]);
  const cards = [...new Set(((cardRows ?? []) as { card_name: string }[]).map((c) => c.card_name))].slice(0, 20);
  const allRows = (data ?? []) as unknown as Row[];
  const prims = allRows.filter((r) => r.prim_flag && r.kind === "gider");
  const primTotal = prims.reduce((t, r) => t + Number(r.amount), 0);
  const rows = sp.prim === "1" ? prims : allRows;
  const gider = rows.filter((r) => r.kind === "gider").reduce((t, r) => t + Number(r.amount), 0);
  const gelir = rows.filter((r) => r.kind === "gelir").reduce((t, r) => t + Number(r.amount), 0);

  // Kişi bazında
  const byPerson = new Map<string, { name: string; gider: number; gelir: number; n: number }>();
  for (const r of rows) {
    const p = byPerson.get(r.created_by) ?? { name: r.creator?.full_name ?? "-", gider: 0, gelir: 0, n: 0 };
    p[r.kind] += Number(r.amount); p.n++;
    byPerson.set(r.created_by, p);
  }

  const accessRows = ((access as { data: unknown }).data ?? []) as { user_id: string; user: { full_name: string } | null }[];
  const accessIds = new Set(accessRows.map((a) => a.user_id));
  const addable = (((people as { data: unknown }).data ?? []) as { id: string; full_name: string }[]).filter((p) => !accessIds.has(p.id));

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold">💸 Şirket Harcamaları</h1>
          <p className="text-slate-600">Şirket için yapılan harcamaları ve şirkete gelen parayı buraya girin. Bu ekranı yalnız yetkili kişiler görür.</p>
        </div>
        <div className="flex items-center gap-2">
          <Link href={`/harcamalar?ay=${shift(ay, -1)}`} className="btn-light">‹</Link>
          <span className="min-w-32 text-center font-semibold">{label(ay)}</span>
          {ay < thisMonth ? <Link href={`/harcamalar?ay=${shift(ay, 1)}`} className="btn-light">›</Link> : <span className="btn-light opacity-40">›</span>}
        </div>
      </div>

      {/* Hızlı giriş */}
      <div className="card">
        <ActionForm action={addExpense} submitLabel="Kaydet" className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-[auto_9rem_1fr_10rem] sm:items-end">
            <div className="flex gap-1 rounded-lg bg-slate-100 p-1 text-sm">
              <label className="cursor-pointer rounded-md px-3 py-1.5 has-[:checked]:bg-red-600 has-[:checked]:text-white">
                <input type="radio" name="kind" value="gider" defaultChecked className="sr-only" />Harcama
              </label>
              <label className="cursor-pointer rounded-md px-3 py-1.5 has-[:checked]:bg-green-600 has-[:checked]:text-white">
                <input type="radio" name="kind" value="gelir" className="sr-only" />Gelen para
              </label>
            </div>
            <label className="text-sm">Tutar (₺)
              <input name="amount" inputMode="decimal" required placeholder="0,00" className="input" />
            </label>
            <label className="text-sm">Açıklama
              <input name="description" required maxLength={300} placeholder="Örn. ofis kirası, kırtasiye, Ayşe'ye prim" className="input" />
            </label>
            <label className="text-sm">Tarih
              <input type="date" name="spent_on" defaultValue={ay === thisMonth ? today : `${ay}-01`} max={today} className="input" />
            </label>
          </div>
          <div className="grid gap-3 sm:grid-cols-[1fr_auto_1fr] sm:items-end">
            <label className="text-sm">Ne için?
              <select name="category" defaultValue="genel" className="input">
                {Object.entries(CAT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            <div className="text-sm">Ödeme yöntemi
              <div className="mt-1 flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1">
                {(["nakit", "kart", "havale"] as const).map((k) => (
                  <label key={k} className="cursor-pointer rounded-md px-3 py-1.5 has-[:checked]:bg-slate-900 has-[:checked]:text-white">
                    <input type="radio" name="payment_method" value={k} className="peer sr-only" />{PM[k]}
                  </label>
                ))}
              </div>
            </div>
            <label className="text-sm">Hangi kart? <span className="text-slate-400">(kartla ödendiyse)</span>
              <input name="card_name" list="expense-cards" maxLength={80} placeholder="Örn. Garanti şirket kartı" className="input" />
              <datalist id="expense-cards">{cards.map((c) => <option key={c} value={c} />)}</datalist>
            </label>
          </div>
          <p className="text-xs text-slate-500">Gelen parada ödeme yöntemi isteğe bağlı. Harcamada nakit / kart / havale seçmek zorunlu.</p>
        </ActionForm>
      </div>

      {/* Ay özeti */}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="card"><div className="text-sm text-slate-500">Toplam harcama</div><div className="text-2xl font-bold text-red-700">{tl(gider)}</div></div>
        <div className="card"><div className="text-sm text-slate-500">Gelen para</div><div className="text-2xl font-bold text-green-700">{tl(gelir)}</div></div>
        <div className="card"><div className="text-sm text-slate-500">Fark (gelen − harcama)</div>
          <div className={`text-2xl font-bold ${gelir - gider < 0 ? "text-red-700" : "text-green-700"}`}>{tl(gelir - gider)}</div></div>
      </div>

      {isAdmin && prims.length > 0 && (
        <div className="card border-l-4 border-amber-500 bg-amber-50">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <b>⚠️ Bu ay prim / personel ödemesi gibi görünen {prims.length} kayıt · {tl(primTotal)}</b>
            {sp.prim === "1"
              ? <Link href={`/harcamalar?ay=${ay}`} className="btn-light py-1 text-sm">Tümünü göster</Link>
              : <Link href={`/harcamalar?ay=${ay}&prim=1`} className="btn-light py-1 text-sm">Sadece bunları göster</Link>}
          </div>
          <ul className="mt-2 space-y-1 text-sm">
            {prims.slice(0, 8).map((r) => (
              <li key={r.id}>{date(r.spent_on)} · <b>{tl(Number(r.amount))}</b> · {r.description} · <span className="text-slate-600">{r.creator?.full_name}{r.payment_method ? ` · ${PM[r.payment_method]}${r.card_name ? ` (${r.card_name})` : ""}` : ""}</span></li>
            ))}
          </ul>
        </div>
      )}

      {/* Liste */}
      <div className="card p-0">
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
          <b>{label(ay)} kayıtları ({rows.length}){sp.prim === "1" ? " · yalnız prim" : ""}</b>
          {rows.length > 0 && <a href={`/harcamalar/csv?ay=${ay}`} className="btn-light py-1 text-sm">⬇️ Ay sonu raporu (Excel)</a>}
        </div>
        {rows.length ? (
          <ul className="divide-y divide-slate-100">
            {rows.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2">
                <span className="w-20 text-sm text-slate-500">{date(r.spent_on)}</span>
                <span className={`pill ${r.kind === "gelir" ? "!bg-green-100 !text-green-800" : "!bg-red-100 !text-red-800"}`}>{r.kind === "gelir" ? "Gelen" : "Harcama"}</span>
                <span className="min-w-0 flex-1">{r.prim_flag && isAdmin ? "⚠️ " : ""}{r.description}
                  <span className="block text-xs text-slate-500">
                    {[r.category ? CAT[r.category] : null, r.payment_method ? PM[r.payment_method] + (r.card_name ? ` · ${r.card_name}` : "") : null].filter(Boolean).join(" · ")}
                  </span>
                </span>
                <span className="text-xs text-slate-500" title={dateTime(r.created_at)}>{r.creator?.full_name}</span>
                <b className={`w-32 text-right ${r.kind === "gelir" ? "text-green-700" : "text-red-700"}`}>{r.kind === "gelir" ? "+" : "−"}{tl(Number(r.amount))}</b>
                {(r.created_by === me.id || isAdmin) && (
                  <ActionForm action={removeExpense} submitLabel="Sil" resetOnSuccess={false} confirm={`"${r.description}" kaydı silinsin mi?`}>
                    <input type="hidden" name="id" value={r.id} />
                  </ActionForm>
                )}
              </li>
            ))}
          </ul>
        ) : <p className="p-4 text-sm text-slate-500">Bu ay için kayıt yok.</p>}
      </div>

      {byPerson.size > 1 && (
        <div className="card">
          <b>Kim ne girdi</b>
          <table className="mt-2 w-full text-sm">
            <thead><tr className="text-left text-slate-500"><th>Kişi</th><th className="text-right">Kayıt</th><th className="text-right">Harcama</th><th className="text-right">Gelen</th></tr></thead>
            <tbody>
              {[...byPerson.values()].map((p) => (
                <tr key={p.name} className="border-t border-slate-100"><td className="py-1">{p.name}</td><td className="text-right">{p.n}</td>
                  <td className="text-right">{tl(p.gider)}</td><td className="text-right">{tl(p.gelir)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {isAdmin && (
        <details className="card">
          <summary className="cursor-pointer font-semibold">🔒 Bu ekranı kimler görür?</summary>
          <p className="mt-2 text-sm text-slate-600">Siz (admin) her zaman görürsünüz. Listeye yalnız siz kişi ekleyip çıkarabilirsiniz.</p>
          <ul className="mt-2 space-y-1">
            {accessRows.map((a) => (
              <li key={a.user_id} className="flex items-center gap-3">
                <span>{a.user?.full_name}</span>
                <ActionForm action={setExpenseAccess} submitLabel="Çıkar" resetOnSuccess={false} confirm={`${a.user?.full_name} bu ekranı artık görmesin mi?`}>
                  <input type="hidden" name="user_id" value={a.user_id} /><input type="hidden" name="op" value="remove" />
                </ActionForm>
              </li>
            ))}
          </ul>
          {addable.length > 0 && (
            <ActionForm action={setExpenseAccess} submitLabel="Ekle" className="mt-3 flex items-center gap-2">
              <select name="user_id" className="input w-56" defaultValue="">
                <option value="" disabled>Kişi seçin</option>
                {addable.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
              </select>
            </ActionForm>
          )}
        </details>
      )}
    </div>
  );
}
