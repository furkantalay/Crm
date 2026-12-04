import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import ActionForm from "@/components/ActionForm";
import { date, todayIst } from "@/lib/format";
import { LEAVE_LABEL } from "@/lib/leaves";
import { addLeave, removeLeave } from "./actions";

type Leave = { id: number; user_id: string; day_from: string; day_to: string; kind: string; note: string | null; person: { full_name: string } | null; creator: { full_name: string } | null };

const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5) + 1;

export default async function LeavesPage() {
  const me = await requireRole(["admin", "yonetici", "analist"]);
  const canEdit = me.role === "admin" || me.role === "yonetici";
  const today = todayIst();
  const past = new Date(Date.parse(today) - 60 * 864e5).toISOString().slice(0, 10);
  const supabase = await createClient();
  const [{ data: rows }, { data: people }] = await Promise.all([
    supabase.from("staff_leaves").select("id, user_id, day_from, day_to, kind, note, person:profiles!user_id(full_name), creator:profiles!created_by(full_name)")
      .eq("is_active", true).gte("day_to", past).order("day_from", { ascending: false }).limit(200),
    supabase.from("profiles").select("id, full_name, role").eq("is_active", true).not("role", "in", "(admin,analist)").neq("full_name", "WEB").order("full_name"),
  ]);
  const leaves = (rows ?? []) as unknown as Leave[];
  const nowList = leaves.filter((l) => l.day_from <= today && l.day_to >= today);
  const upcoming = leaves.filter((l) => l.day_from > today).reverse();
  const done = leaves.filter((l) => l.day_to < today);

  const Item = ({ l }: { l: Leave }) => (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2">
      <b className="min-w-32">{l.person?.full_name}</b>
      <span className="pill">{LEAVE_LABEL[l.kind] ?? l.kind}</span>
      <span className="text-sm">{l.day_from === l.day_to ? date(l.day_from) : `${date(l.day_from)} – ${date(l.day_to)} (${days(l.day_from, l.day_to)} gün)`}</span>
      {l.note && <span className="text-sm text-slate-600">· {l.note}</span>}
      <span className="ml-auto text-xs text-slate-400">giren: {l.creator?.full_name}</span>
      {canEdit && (
        <ActionForm action={removeLeave} submitLabel="Sil" resetOnSuccess={false} confirm={`${l.person?.full_name} için bu izin silinsin mi?`}>
          <input type="hidden" name="id" value={l.id} />
        </ActionForm>
      )}
    </li>
  );

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div>
        <h1 className="text-3xl font-bold">🏖 Personel izinleri</h1>
        <p className="text-slate-600">İzinli olduğu günlerde kişi raporlarda &ldquo;izinli&rdquo; görünür; ona data dağıtılmaz, &ldquo;aranmadı&rdquo;, &ldquo;uygulama bağlı değil&rdquo; ve görev hatırlatmaları gitmez. Yarım gün izinde uyarılar devam eder.</p>
      </div>

      {canEdit && (
        <div className="card">
          <ActionForm action={addLeave} submitLabel="İzni kaydet" className="grid gap-3 sm:grid-cols-[1fr_10rem_10rem_11rem] sm:items-end">
            <label className="text-sm">Kişi
              <select name="user_id" required defaultValue="" className="input">
                <option value="" disabled>Seçin</option>
                {(people ?? []).map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
              </select>
            </label>
            <label className="text-sm">Başlangıç
              <input type="date" name="day_from" required defaultValue={today} className="input" />
            </label>
            <label className="text-sm">Bitiş <span className="text-slate-400">(tek günse boş)</span>
              <input type="date" name="day_to" className="input" />
            </label>
            <label className="text-sm">Tür
              <select name="kind" defaultValue="izin" className="input">
                {Object.entries(LEAVE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            <label className="text-sm sm:col-span-4">Not (isteğe bağlı)
              <input name="note" maxLength={300} placeholder="Örn. yıllık izin, düğün" className="input" />
            </label>
          </ActionForm>
        </div>
      )}

      <div className="card p-0">
        <h2 className="border-b border-slate-100 px-4 py-3 font-semibold">Bugün izinli ({nowList.length})</h2>
        {nowList.length ? <ul className="divide-y divide-slate-100">{nowList.map((l) => <Item key={l.id} l={l} />)}</ul> : <p className="p-4 text-sm text-slate-500">Bugün izinli kimse yok.</p>}
      </div>
      <div className="card p-0">
        <h2 className="border-b border-slate-100 px-4 py-3 font-semibold">Yaklaşan izinler ({upcoming.length})</h2>
        {upcoming.length ? <ul className="divide-y divide-slate-100">{upcoming.map((l) => <Item key={l.id} l={l} />)}</ul> : <p className="p-4 text-sm text-slate-500">Planlanmış izin yok.</p>}
      </div>
      {!!done.length && (
        <details className="card p-0">
          <summary className="cursor-pointer px-4 py-3 font-semibold">Son 60 gün ({done.length})</summary>
          <ul className="divide-y divide-slate-100">{done.map((l) => <Item key={l.id} l={l} />)}</ul>
        </details>
      )}
    </div>
  );
}
