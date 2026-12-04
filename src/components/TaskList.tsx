import ActionForm from "@/components/ActionForm";

export type Task = {
  id: number; title: string; details: string | null; due_at: string | null; status: string; done_at: string | null;
  done_note: string | null; remind_count: number; created_at: string; created_by: string; assignee: string | null;
  nag_minutes?: number | null; updates?: { at: string; note: string; until?: string; by?: string }[] | null; snooze_until?: string | null; confirmed_at?: string | null;
  verify_status?: string | null; verify?: { ozet?: string } | null;
  creator?: { full_name: string } | null; person?: { full_name: string } | null;
};
type Act = (s: { ok?: string; error?: string } | null, f: FormData) => Promise<{ ok?: string; error?: string } | null>;

const fmt = (d: string) => new Date(d).toLocaleString("tr-TR", { timeZone: "Europe/Istanbul", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

export default function TaskList({ tasks, action, report, confirm, reply, asAssignee, meId, showPerson, showCreator, empty }: {
  tasks: Task[]; action: Act; report?: Act; confirm?: Act; reply?: Act; asAssignee?: boolean; meId?: string;
  showPerson?: boolean; showCreator?: boolean; empty?: string;
}) {
  if (!tasks.length) return <p className="p-4 text-sm text-slate-500">{empty ?? "Kayıt yok."}</p>;
  const now = Date.now();
  return (
    <ul className="divide-y divide-slate-100">
      {tasks.map((t) => {
        const late = t.status === "acik" && t.due_at && new Date(t.due_at).getTime() < now;
        // Başkasının verdiği iş: alan kişi açıklama yazmadan kapatamaz, iptal edemez.
        const fromOther = !!asAssignee && !!meId && t.created_by !== meId;
        const updates = (t.updates ?? []).slice(-8);
        const delegated = !!t.assignee && t.assignee !== t.created_by;
        const awaiting = t.status === "yapildi" && delegated && !t.confirmed_at;
        return (
          <li key={t.id} className={`px-4 py-3 ${t.status !== "acik" && !awaiting ? "opacity-70" : ""} ${awaiting ? "bg-amber-50" : ""}`}>
            <div className="flex flex-wrap items-start gap-3">
              <div className="min-w-0 flex-1">
                <div className={`font-medium ${t.status === "yapildi" ? "line-through" : ""}`}>{t.title}</div>
                {t.details && <div className="text-sm text-slate-600">{t.details}</div>}
                <div className="mt-1 flex flex-wrap gap-x-3 text-xs text-slate-500">
                  {showPerson && <span>👤 {t.person?.full_name ?? "Ben"}</span>}
                  {showCreator && t.creator && <span>Veren: {t.creator.full_name}</span>}
                  {t.due_at && <span className={late ? "font-semibold text-red-600" : ""}>⏰ {fmt(t.due_at)}{late ? " · gecikti" : ""}</span>}
                  {t.status === "acik" && t.snooze_until && new Date(t.snooze_until).getTime() > now
                    ? <span className="font-medium text-sky-700">⏸ {fmt(t.snooze_until)}&apos;e kadar beklemede (hatırlatma yok)</span>
                    : t.nag_minutes && t.status === "acik" && <span className="font-medium text-amber-700">⏱️ {t.nag_minutes} dk&apos;da bir takipte</span>}
                  {t.remind_count > 0 && t.status === "acik" && <span>🔔 {t.remind_count} kez soruldu</span>}
                  {t.status === "yapildi" && t.done_at && <span className="text-green-700">☑️ tiklendi {fmt(t.done_at)}</span>}
                  {awaiting && <span className="font-semibold text-amber-700">⏳ teyit bekliyor</span>}
                  {t.status === "yapildi" && delegated && t.confirmed_at && <span className="font-semibold text-green-700">✔️ {t.verify_status === "dogrulandi" ? "sistem teyit etti" : "teyit edildi"}</span>}
                  {t.status === "iptal" && <span>İptal</span>}
                </div>
              </div>
              {t.status === "acik" && !fromOther && (
                <div className="flex flex-wrap items-start gap-2">
                  <ActionForm action={action} submitLabel="✅ Yapıldı" className="flex items-start gap-2" resetOnSuccess={false}>
                    <input type="hidden" name="id" value={t.id} />
                    <input type="hidden" name="status" value="yapildi" />
                    <input name="note" placeholder="Not (isteğe bağlı)" className="input w-40 py-1 text-sm" />
                  </ActionForm>
                  <ActionForm action={action} submitLabel="İptal" resetOnSuccess={false} confirm="Bu iş iptal edilsin mi?">
                    <input type="hidden" name="id" value={t.id} />
                    <input type="hidden" name="status" value="iptal" />
                  </ActionForm>
                </div>
              )}
              {awaiting && !fromOther && confirm && (
                <div className="flex flex-wrap items-start gap-2">
                  <ActionForm action={confirm} submitLabel="✔️ Teyit et, yapıldı" resetOnSuccess={false}>
                    <input type="hidden" name="id" value={t.id} /><input type="hidden" name="ok" value="1" />
                  </ActionForm>
                  <ActionForm action={confirm} submitLabel="↩️ Yapılmamış" className="flex items-start gap-2" resetOnSuccess={false}>
                    <input type="hidden" name="id" value={t.id} /><input type="hidden" name="ok" value="0" />
                    <input name="note" placeholder="Ne eksik? (kişiye gider)" className="input w-44 py-1 text-sm" />
                  </ActionForm>
                </div>
              )}
              {t.status !== "acik" && !fromOther && !(awaiting && confirm) && (
                <ActionForm action={action} submitLabel="Geri aç" resetOnSuccess={false}>
                  <input type="hidden" name="id" value={t.id} />
                  <input type="hidden" name="status" value="acik" />
                </ActionForm>
              )}
            </div>

            {t.status === "yapildi" && t.verify_status && t.verify?.ozet && (
              <div className={`mt-2 rounded-lg px-3 py-2 text-sm ${t.verify_status === "dogrulandi" ? "bg-green-50 text-green-900" : t.verify_status === "bulunamadi" ? "bg-red-50 text-red-900" : "bg-slate-50 text-slate-700"}`}>
                <span className="font-semibold">{t.verify_status === "dogrulandi" ? "🤖 Sistem doğruladı:" : t.verify_status === "bulunamadi" ? "⚠️ Sistemde kayıt yok:" : t.verify_status === "kismen" ? "🤖 Sistem kontrolü:" : "🤖 Sistem:"}</span> {t.verify.ozet}
              </div>
            )}
            {t.status === "yapildi" && t.done_note && (
              <div className="mt-2 rounded-lg bg-green-50 px-3 py-2 text-sm text-green-900">
                <span className="font-semibold">Açıklama:</span> {t.done_note}
              </div>
            )}
            {updates.length > 0 && (
              <ul className="mt-2 space-y-1 rounded-lg border-l-4 border-blue-400 bg-blue-50 px-3 py-2 text-sm text-slate-800">
                {updates.map((u, i) => {
                  const mineSide = u.by === "veren";
                  const who = mineSide
                    ? (asAssignee ? t.creator?.full_name ?? "Görevi veren" : "Siz")
                    : (asAssignee ? "Siz" : t.person?.full_name ?? "");
                  return (
                    <li key={i} className={mineSide ? "ml-6 rounded-md bg-white/70 px-2 py-1" : ""}>
                      <span className={`text-xs ${mineSide ? "font-medium text-indigo-700" : "text-slate-500"}`}>{mineSide ? "↪️" : "💬"} {who ? `${who} · ` : ""}{fmt(u.at)}</span> {u.note}
                      {u.until ? <span className="ml-1 text-xs font-medium text-sky-700">⏸ {u.until.split("-").reverse().join(".")}</span> : null}
                    </li>
                  );
                })}
              </ul>
            )}

            {reply && delegated && !fromOther && t.status !== "iptal" && !(t.status === "yapildi" && t.confirmed_at) && (
              <ActionForm action={reply} submitLabel="↪️ Cevapla" className="mt-2 flex items-start gap-2">
                <input type="hidden" name="id" value={t.id} />
                <input name="note" required maxLength={2000} placeholder={`${t.person?.full_name ?? "Kişiye"} cevap yaz… (bildirim gider)`} className="input flex-1 py-1.5 text-sm" />
              </ActionForm>
            )}

            {t.status === "acik" && fromOther && (
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                <ActionForm action={action} submitLabel="☑️ Yapıldı (tikle)" className="flex flex-col gap-2">
                  <input type="hidden" name="id" value={t.id} />
                  <input type="hidden" name="status" value="yapildi" />
                  <input name="note" placeholder="Kısa not (isteğe bağlı)" className="input text-sm" />
                  <span className="text-xs text-slate-500">Tikleyince görevi veren kişiye teyit için bildirim gider.</span>
                </ActionForm>
                {report && (
                  <ActionForm action={report} submitLabel="💬 Durum bildir" className="flex flex-col gap-2">
                    <input type="hidden" name="id" value={t.id} />
                    <textarea name="note" required minLength={5} rows={2} placeholder="Bitmediyse ne aşamada, ne zaman biter? (örn. &quot;Ayın 5'inde ödeyecek&quot;)" className="input text-sm" />
                    <label className="text-xs text-slate-500">Yeni tarih (isteğe bağlı) — o güne kadar hatırlatma gelmez
                      <input type="date" name="until" className="input mt-1 text-sm" /></label>
                  </ActionForm>
                )}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
