import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import CoachAdmin, { type Acc } from "./CoachAdmin";

export default async function ReklamKocuPage() {
  await requireRole(["admin"]);
  const supabase = await createClient();
  const { data: accs } = await supabase.from("coach_accounts")
    .select("id, owner_name, ad_account_id, link_token, active, note, last_check, last_report_at, created_at").order("created_at");
  const ids = (accs ?? []).map((a) => a.id);
  const { data: reps } = ids.length
    ? await supabase.from("coach_reports").select("id, account_id, period_start, period_end, report, created_at").in("account_id", ids).order("created_at", { ascending: false }).limit(50)
    : { data: [] };
  const { data: msgs } = ids.length
    ? await supabase.from("coach_messages").select("account_id").in("account_id", ids).eq("role", "user")
    : { data: [] };
  const qCount: Record<number, number> = {};
  (msgs ?? []).forEach((m) => { qCount[m.account_id as number] = (qCount[m.account_id as number] ?? 0) + 1; });
  const list: Acc[] = (accs ?? []).map((a) => ({ ...a, questions: qCount[a.id] ?? 0, latest: (reps ?? []).find((r) => r.account_id === a.id) ?? null })) as Acc[];
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div>
        <h1 className="text-3xl font-bold">🎯 Yapay Zekâ Reklam Koçu <span className="align-middle text-sm font-normal text-amber-700">pilot · yalnız sen</span></h1>
        <p className="text-slate-600">Bağlanan reklam hesaplarını yalnız <b>okur</b>; her pazartesi Furkan&apos;ın bakış açısıyla haftalık rapor hazırlar, sahibinin sorularını cevaplar. Hesaplarda hiçbir şeyi değiştirmez.</p>
      </div>
      <CoachAdmin accounts={list} />
    </div>
  );
}
