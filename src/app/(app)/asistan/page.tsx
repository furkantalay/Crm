import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import VoiceNote from "@/components/VoiceNote";
import AutoRefresh from "@/components/AutoRefresh";
import TaskList, { type Task } from "@/components/TaskList";
import { assistantAdd, confirmTask, replyTask, setTaskStatus } from "./actions";

const SEL = "id, title, details, due_at, status, done_at, done_note, remind_count, nag_minutes, updates, snooze_until, confirmed_at, verify, verify_status, created_at, created_by, assignee, person:profiles!assignee(full_name)";

export default async function AssistantPage() {
  const me = await requireRole(["admin", "yonetici", "analist"]);
  const supabase = await createClient();
  const weekAgo = new Date(Date.now() - 7 * 864e5).toISOString();
  const [{ data: open }, { data: done }] = await Promise.all([
    supabase.from("tasks").select(SEL).eq("created_by", me.id).or("status.eq.acik,and(status.eq.yapildi,confirmed_at.is.null)").order("due_at", { ascending: true, nullsFirst: false }),
    supabase.from("tasks").select(SEL).eq("created_by", me.id).neq("status", "acik").or("status.eq.iptal,confirmed_at.not.is.null").gte("created_at", weekAgo).order("done_at", { ascending: false }).limit(30),
  ]);
  const all = (open ?? []) as unknown as Task[];
  const mine = all.filter((t) => !t.assignee || t.assignee === me.id);
  const team = all.filter((t) => t.assignee && t.assignee !== me.id);
  const late = team.filter((t) => t.status === "acik" && t.due_at && new Date(t.due_at) < new Date()).length;
  const toConfirm = team.filter((t) => t.status === "yapildi").length;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <AutoRefresh seconds={30} />
      <div>
        <h1 className="text-3xl font-bold">🤖 Asistan</h1>
        <p className="text-slate-600">Aklına geleni yaz ya da söyle. Asistan işlere böler, ekipten birine aitse ona iletir, bitene kadar hatırlatır ve bittiğinde sana haber verir.</p>
      </div>
      <div className="card scroll-mt-24" data-focus>
        <VoiceNote action={assistantAdd} rows={4} submitLabel="✨ Asistana ver" pendingLabel="Asistan düzenliyor…" footer={null}
          placeholder={'Örn: "Pazartesi WhatsApp ana hattını yeni portföye bağlamaya devam edeceğim, önce Facebook sayfası ile Instagram bağlantısını kontrol et. Merve cuma akşamına kadar haftalık satış raporunu hazırlasın. Zeynep yarın 11\'de Ahmet Bey\'i arasın."'} />
      </div>

      <div className="card p-0">
        <h2 className="p-4 pb-0 text-lg font-semibold">📝 Benim işlerim ve notlarım ({mine.length})</h2>
        <TaskList tasks={mine} action={setTaskStatus} empty="Açık işin yok." />
      </div>

      <div className="card p-0">
        <h2 className="p-4 pb-0 text-lg font-semibold">👥 Ekibe verdiklerim ({team.length}){late ? <span className="ml-2 text-sm text-red-600">{late} gecikmiş</span> : null}{toConfirm ? <span className="ml-2 text-sm text-amber-700">{toConfirm} teyit bekliyor</span> : null}</h2>
        <TaskList tasks={team} action={setTaskStatus} confirm={confirmTask} reply={replyTask} meId={me.id} showPerson empty="Ekipte bekleyen iş yok." />
      </div>

      <div className="card p-0">
        <h2 className="p-4 pb-0 text-lg font-semibold">Son 7 gün teyit edilen / iptal</h2>
        <TaskList tasks={(done ?? []) as unknown as Task[]} action={setTaskStatus} showPerson empty="Henüz yok." />
      </div>
    </div>
  );
}
