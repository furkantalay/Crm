import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import ActionForm from "@/components/ActionForm";
import { addStory, toggleStory } from "./actions";

type Story = { id: number; student: string; sector: string | null; city: string | null; story: string; result: string | null; is_active: boolean };

export default async function StoriesPage() {
  await requireRole(["admin", "yonetici"]);
  const supabase = await createClient();
  const { data } = await supabase.from("success_stories").select("id, student, sector, city, story, result, is_active")
    .order("is_active", { ascending: false }).order("created_at", { ascending: false });
  const rows = (data ?? []) as Story[];

  return (
    <div className="space-y-4">
      <h1 className="text-3xl font-bold">🏆 Başarı hikâyeleri</h1>
      <p className="text-sm text-slate-600">
        Satış koçu satışçılara yalnızca buradaki gerçek örnekleri anlatır; kişinin sektörüne ve şehrine en yakın olanı seçer. Hiçbir hikâyeyi kendisi uydurmaz.
        Öğrencinin adını izin verdiği kadarıyla yazın (ör. &quot;Ayşe H.&quot; ya da &quot;Kadıköy&apos;de bir kuaför&quot;).
      </p>

      <div className="card">
        <h2 className="mb-3 text-lg font-semibold">Yeni hikâye</h2>
        <ActionForm action={addStory} submitLabel="Ekle" className="space-y-3">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <div><label className="label">Öğrenci *</label><input name="student" className="input" required placeholder="Ayşe H." /></div>
            <div><label className="label">Sektör</label><input name="sector" className="input" placeholder="Kuaför / Güzellik" /></div>
            <div><label className="label">Şehir</label><input name="city" className="input" placeholder="İzmir" /></div>
          </div>
          <div><label className="label">Hikâye *</label><textarea name="story" rows={3} className="input" required placeholder="Eğitimden önce reklamları bir ajansa yaptırıyordu; eğitimden sonra kendi reklamlarını yönetmeye başladı..." /></div>
          <div><label className="label">Sonuç (rakam varsa)</label><input name="result" className="input" placeholder="Ajans ücreti yerine kendi bütçesiyle ayda ~40 randevu" /></div>
        </ActionForm>
      </div>

      <div className="space-y-2">
        {rows.map((s) => (
          <div key={s.id} className={`card ${s.is_active ? "" : "opacity-60"}`}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="space-y-1 text-sm">
                <div className="flex flex-wrap items-center gap-2"><b className="text-base">{s.student}</b>
                  {s.sector && <span className="pill">{s.sector}</span>}{s.city && <span className="pill">{s.city}</span>}
                  {!s.is_active && <span className="pill bg-red-100 text-red-800">Pasif</span>}</div>
                <p className="text-slate-700">{s.story}</p>
                {s.result && <p><span className="font-medium">Sonuç:</span> {s.result}</p>}
              </div>
              <ActionForm action={toggleStory} submitLabel={s.is_active ? "Pasife al" : "Aktif et"} resetOnSuccess={false}>
                <input type="hidden" name="id" value={s.id} /><input type="hidden" name="active" value={s.is_active ? "0" : "1"} />
              </ActionForm>
            </div>
          </div>
        ))}
        {!rows.length && <p className="text-sm text-slate-500">Henüz hikâye yok. İlk başarı hikâyelerini ekleyin; koç bunları satışçılara örnek olarak verir.</p>}
      </div>
    </div>
  );
}
