import Link from "next/link";
import { callDur, callIcon, callLabel } from "@/lib/calls";
import { notFound } from "next/navigation";
import { can, getMe, isStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { date, dateTime, tl, todayIst } from "@/lib/format";
import ReceiptGallery from "@/components/ReceiptGallery";
import { RECEIPT_COLS, receiptAccounts, receiptUrls, type Receipt } from "@/lib/receipts";
import AccountSelect from "@/components/AccountSelect";
import ActionForm from "@/components/ActionForm";
import { igUrl } from "@/lib/instagram";
import { ScoreBadge } from "@/components/ScoreBadge";
import VoiceNote from "@/components/VoiceNote";
import SalesCoach, { type CoachRow } from "@/components/SalesCoach";
import PaymentProviderFields from "@/components/PaymentProviderFields";
import { saveInstagram, renameCustomer, addInteraction, addInvoice, addReceipt, addSale, aiSummarize, coachAsk, voiceNote, cancelPaymentLink, createPaymentLink, setActive, updateAssignment } from "./actions";
import { addExpected } from "../../beklenen-satislar/actions";
import { shareCustomer } from "../../mesajlar/actions";
import { addMeeting } from "../../toplantilar/actions";

export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const me = await getMe();
  const supabase = await createClient();

  const { data: c } = await supabase.from("v_customer_list").select("*").eq("id", id).maybeSingle();
  if (!c) notFound();

  const { data: related } = await supabase.rpc("customer_related_history", { p_customer: Number(id) });
  const [{ data: raw }, { data: history }, { data: sales }, { data: lookups }, { data: products }, { data: sellers }, { data: calls }, { data: links }, { data: myRooms }, { data: ai }, { data: coach }] = await Promise.all([
    supabase.from("customers").select("email, extra, created_at, instagram").eq("id", id).single(),
    supabase.from("interactions").select("id, note, channel, created_at, next_followup_at, user:profiles(full_name), status:lookups(label)")
      .eq("customer_id", id).order("created_at", { ascending: false }).limit(200),
    supabase.from("v_sale_list").select("*").eq("customer_id", id).order("order_date", { ascending: false }),
    supabase.from("lookups").select("id, category, label").eq("is_active", true).order("sort_order"),
    supabase.from("products").select("id, name, kind").eq("is_active", true).order("kind", { ascending: false }).order("sort_order"),
    supabase.from("profiles").select("id, full_name").eq("role", "satisci").eq("is_active", true).order("full_name"),
    supabase.from("v_call_list").select("id, direction, started_at, duration_sec, user_name")
      .eq("customer_id", id).order("started_at", { ascending: false }).limit(100),
    supabase.from("payment_links").select("id, amount, currency, provider, amount_try, description, url, status, created_at, paid_at, error")
      .eq("customer_id", id).order("created_at", { ascending: false }).limit(20),
    supabase.rpc("chat_my_rooms"),
    supabase.from("customer_ai").select("score, label, grp, reason, next_step, summary, scored_at, summarized_at").eq("customer_id", id).maybeSingle(),
    supabase.from("sales_coach").select("mode, question, advice, created_at").eq("customer_id", id).order("created_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const { data: rcp } = await supabase.from("payment_receipts").select(RECEIPT_COLS).eq("customer_id", id).order("created_at", { ascending: false });
  const receipts = (rcp ?? []) as unknown as Receipt[];
  const [{ data: linkReqs }, { data: invoices }] = await Promise.all([
    supabase.from("payment_link_requests").select("id, amount, floor, status, decision_note, created_at").eq("customer_id", id).order("created_at", { ascending: false }).limit(10),
    supabase.from("invoice_requests").select("id, kind, title, tax_no, tax_office, address, email, status, invoice_no, created_at, issued_at, creator:profiles!created_by(full_name)").eq("customer_id", id).order("created_at", { ascending: false }),
  ]);
  const { data: nameHist } = await supabase.from("customer_name_history")
    .select("old_name, new_name, source, created_at, who:profiles(full_name)").eq("customer_id", id).order("created_at", { ascending: false }).limit(10);
  const srcLabel: Record<string, string> = { elle: "elle", nottan: "görüşme notundan otomatik", sistem: "sistem" };
  const rUrls = await receiptUrls(supabase, receipts.map((r) => r.path));
  const accounts = receiptAccounts(me);
  const L = (cat: string) => (lookups ?? []).filter((l) => l.category === cat);
  const extra = (raw?.extra ?? {}) as Record<string, string>;
  const staff = isStaff(me.role);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href="/datalar" className="text-sm text-slate-500 hover:underline">← Datalar</Link>
          <h1 className="text-3xl font-bold">{c.full_name}</h1>
          {(nameHist ?? []).length > 0 && (
            <div className="mt-1 space-y-0.5 text-xs text-amber-800">
              {(nameHist ?? []).map((h, i) => {
                const who = (h.who as unknown as { full_name: string } | null)?.full_name;
                return (
                  <p key={i}>🔁 İsim değişti: <b>{h.old_name ?? "isimsiz kayıt"}</b> → <b>{h.new_name}</b> · {dateTime(h.created_at)} · {who ?? "Sistem"} ({srcLabel[h.source] ?? h.source})</p>
                );
              })}
            </div>
          )}
          {me.role !== "analist" && (
            <details className="mt-1 text-sm" open={/^\s*(İsimsiz|isimsiz|ana ?hat|anahat)/i.test(c.full_name ?? "")}>
              <summary className="cursor-pointer text-slate-500 hover:underline">✏️ İsmi düzenle</summary>
              <ActionForm action={renameCustomer} submitLabel="Kaydet" className="mt-2 flex flex-wrap items-center gap-2">
                <input type="hidden" name="customer_id" value={c.id} />
                <input name="full_name" defaultValue={/^\s*(İsimsiz|isimsiz|ana ?hat|anahat)/i.test(c.full_name ?? "") ? "" : c.full_name ?? ""} placeholder="Ad Soyad" className="input w-56" required />
              </ActionForm>
            </details>
          )}
          <p className="text-slate-600"><a href={`tel:${c.phone}`} className="font-medium text-blue-700 hover:underline">📞 {c.phone}</a>{raw?.email ? ` · ${raw.email}` : ""}{c.city ? ` · ${c.city}` : ""}</p>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-sm">
            {raw?.instagram
              ? <a href={igUrl(raw.instagram)} target="_blank" rel="noreferrer" className="rounded-full bg-pink-50 px-2 py-0.5 font-medium text-pink-700 hover:underline">📸 @{raw.instagram}</a>
              : <span className="text-slate-400">📸 Instagram yok</span>}
            {me.role !== "analist" && (
              <details className="inline-block">
                <summary className="cursor-pointer text-slate-500 hover:underline">{raw?.instagram ? "değiştir" : "ekle"}</summary>
                <ActionForm action={saveInstagram} submitLabel="Kaydet" resetOnSuccess={false} className="mt-1 flex flex-wrap items-center gap-2">
                  <input type="hidden" name="customer_id" value={c.id} />
                  <input name="instagram" defaultValue={raw?.instagram ?? ""} placeholder="@kullanici ya da instagram linki" className="input w-64" />
                </ActionForm>
              </details>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <span className="pill">{c.data_type ?? "-"}</span>
          <span className={`pill ${c.status_is_won ? "bg-green-100 text-green-800" : ""}`}>{c.status ?? "-"}</span>
          {!c.is_active && <span className="pill bg-red-100 text-red-800">Pasif</span>}
        </div>
      </div>

      <div className="card border-l-4 border-violet-500">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-semibold">🤖 Yapay zekâ</h2>
              {me.role !== "satisci" && <ScoreBadge score={ai?.score} label={ai?.label} big />}
              {me.role !== "satisci" && ai?.grp && <span className="pill">{ai.grp}</span>}
            </div>
            {ai ? (
              <>
                {ai.summary && (me.role !== "satisci" || !/(ihtimal|soğuk|olasılı|puan)/i.test(ai.summary)) && <p className="text-slate-800">{ai.summary}</p>}
                {me.role !== "satisci" && ai.reason && <p className="text-slate-600">{ai.reason}</p>}
                {ai.next_step && (me.role !== "satisci" || !/(ihtimal|soğuk|olasılı|düşük|zayıf|puan)/i.test(ai.next_step)) && <p><span className="font-medium">Sonraki adım:</span> {ai.next_step}</p>}
                <p className="text-xs text-slate-400">Güncelleme: {dateTime(ai.summarized_at ?? ai.scored_at)} · Yapay zekâ önerisidir, son karar sizin.</p>
              </>
            ) : <p className="text-slate-500">Henüz puanlanmadı. Aramadan önce özet almak için butona basın.</p>}
          </div>
          <ActionForm action={aiSummarize} submitLabel={ai?.summary ? "🔄 Özeti yenile" : "✨ Özetle"} resetOnSuccess={false}>
            <input type="hidden" name="customer_id" value={c.id} />
          </ActionForm>
        </div>
      </div>

      <SalesCoach customerId={c.id} last={(coach as CoachRow | null) ?? null} action={coachAsk} />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="card space-y-2 text-sm">
          <h2 className="text-lg font-semibold">Bilgiler</h2>
          <p><span className="text-slate-500">Satışçı:</span> {c.seller_name ?? "Atanmamış"}</p>
          <p><span className="text-slate-500">Atayan:</span> {c.assigner_name ?? "-"}</p>
          <p><span className="text-slate-500">Başvuru:</span> {dateTime(c.applied_at)}</p>
          <p><span className="text-slate-500">Sektör:</span> {c.sector ?? "-"}</p>
          {extra.problem && <p><span className="text-slate-500">Sorun / ihtiyaç:</span> {extra.problem}</p>}
          {extra.interest_training && <p><span className="text-slate-500">İlgilendiği eğitim:</span> {extra.interest_training}</p>}
          {isStaff(me.role) && (() => { const ad = (raw?.extra as Record<string, unknown> | null)?.ad as Record<string, string> | undefined;
            return ad ? <p><span className="text-slate-500">Reklam:</span> {[ad.campaign, ad.adset, ad.ad_name].filter(Boolean).join(" › ") || ad.source}</p> : null; })()}
          {extra.assignment_note && <p><span className="text-slate-500">Atama notu:</span> {extra.assignment_note}</p>}
          <p><span className="text-slate-500">Son işlem:</span> {dateTime(c.last_action_at)}</p>

          {staff && (
            <div className="space-y-3 border-t border-slate-100 pt-3">
              <ActionForm action={updateAssignment} submitLabel="Ata" resetOnSuccess={false} className="space-y-2">
                <input type="hidden" name="customer_id" value={c.id} />
                <label className="label">Satışçıya ata</label>
                <select name="seller_id" defaultValue={c.assigned_to ?? ""} className="input">
                  <option value="">— Atanmamış —</option>
                  {(sellers ?? []).map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}
                </select>
              </ActionForm>
              <ActionForm action={setActive} resetOnSuccess={false}
                          submitLabel={c.is_active ? "Pasife Al" : "Tekrar Aktif Et"}
                          confirm={c.is_active ? "Bu data pasife alınsın mı? (Silinmez, Pasif listesine taşınır.)" : undefined}>
                <input type="hidden" name="customer_id" value={c.id} />
                <input type="hidden" name="active" value={c.is_active ? "0" : "1"} />
              </ActionForm>
            </div>
          )}
        </div>

        <div className="card lg:col-span-2">
          <h2 className="mb-1 text-lg font-semibold">🎙 Sesli not</h2>
          <p className="mb-3 text-sm text-slate-500">Görüşme biter bitmez basın, ne konuştuğunuzu söyleyin.</p>
          <VoiceNote customerId={c.id} action={voiceNote} />
          <h2 className="mb-3 mt-6 border-t pt-4 text-lg font-semibold">Görüşme Ekle</h2>
          <ActionForm action={addInteraction} submitLabel="Görüşmeyi Kaydet" className="space-y-3">
            <input type="hidden" name="customer_id" value={c.id} />
            <textarea name="note" rows={3} className="input" placeholder="Görüşme notu" />
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <div><label className="label">Durum</label>
                <select name="status_id" className="input" defaultValue="">
                  <option value="">Değiştirme</option>
                  {L("contact_status").map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                </select></div>
              <div><label className="label">Kanal</label>
                <select name="channel" className="input" defaultValue="Telefon">
                  {["Telefon", "WhatsApp", "Toplantı", "E-posta"].map((x) => <option key={x}>{x}</option>)}
                </select></div>
              <div><label className="label">Sonraki arama</label>
                <input type="datetime-local" name="next_followup_at" className="input" /></div>
            </div>
          </ActionForm>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="card">
          {!!calls?.length && (
            <div className="mb-4">
              <h2 className="mb-2 text-lg font-semibold">Telefon Görüşmeleri ({calls.length})</h2>
              <ul className="divide-y divide-slate-100 rounded-lg border border-slate-100 text-sm">
                {calls.map((k) => (
                  <li key={k.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                    <span>{callIcon(k.direction, k.duration_sec)}</span>
                    <span className="font-medium">{callLabel(k.direction, k.duration_sec)}</span>
                    {k.duration_sec > 0 && <span className="text-slate-600">{callDur(k.duration_sec)}</span>}
                    <span className="ml-auto text-xs text-slate-500">{dateTime(k.started_at)} · {k.user_name}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <h2 className="mb-3 text-lg font-semibold">Görüşme Geçmişi ({history?.length ?? 0})</h2>
          <ul className="space-y-3">
            {(history ?? []).map((h) => {
              const u = h.user as unknown as { full_name: string } | null;
              const s = h.status as unknown as { label: string } | null;
              return (
                <li key={h.id} className="rounded-lg border border-slate-100 p-3 text-sm">
                  <div className="mb-1 flex flex-wrap gap-2 text-xs text-slate-500">
                    <span>{dateTime(h.created_at)}</span><span>·</span><span>{u?.full_name ?? "Sistem"}</span>
                    {h.channel && <span className="pill">{h.channel}</span>}
                    {s && <span className="pill">{s.label}</span>}
                  </div>
                  <p className="whitespace-pre-wrap">{h.note ?? "-"}</p>
                  {h.next_followup_at && <p className="mt-1 text-xs text-blue-700">Sonraki arama: {dateTime(h.next_followup_at)}</p>}
                </li>
              );
            })}
            {!history?.length && <li className="text-sm text-slate-500">Henüz görüşme yok.</li>}
          </ul>
          {(related as { customer_id: number; owner_name: string | null; owner_active: boolean; created_at: string; author: string | null; channel: string | null; note: string }[] | null)?.length ? (
            <div className="mt-5 rounded-lg bg-amber-50 p-3">
              <h3 className="mb-1 font-semibold">📜 Bu numaranın önceki kayıtlarındaki notlar ({(related as unknown[]).length})</h3>
              <p className="mb-2 text-xs text-slate-600">Kişi daha önce başka bir kayıtla başvurmuş; o kayıttaki satışçı notları aşağıda.</p>
              <ul className="space-y-2">
                {(related as { customer_id: number; owner_name: string | null; owner_active: boolean; created_at: string; author: string | null; channel: string | null; note: string }[]).map((h, i) => (
                  <li key={i} className="rounded border border-amber-200 bg-white p-2 text-sm">
                    <div className="mb-1 flex flex-wrap gap-2 text-xs text-slate-500">
                      <span>{dateTime(h.created_at)}</span><span>·</span><span>{h.author ?? "Sistem"}</span>
                      {h.channel && <span className="pill">{h.channel}</span>}
                      {h.owner_name && <span className="pill">kayıt sahibi: {h.owner_name}{h.owner_active ? "" : " (ayrıldı)"}</span>}
                    </div>
                    <p className="whitespace-pre-wrap">{h.note}</p>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>

        <div className="space-y-6">
          <div className="card">
            <h2 className="mb-3 text-lg font-semibold">Satışlar</h2>
            {sales?.length ? (
              <ul className="divide-y divide-slate-100 text-sm">
                {sales.map((s) => (
                  <li key={s.id} className="py-2">
                    <div className="flex justify-between font-medium"><span>{date(s.order_date)} · {s.seller_name}</span>
                      <span>{tl(s.amount)}{(me.role === "admin" || me.role === "yonetici") && <Link href={`/satislar/${s.id}`} className="ml-2 text-xs font-normal text-blue-700 hover:underline">Düzenle</Link>}</span></div>
                    <div className="text-xs text-slate-500">{s.products ?? "-"} · {s.sale_source ?? "-"} · {s.payment_method ?? "-"}{s.installments ? ` / ${s.installments} taksit` : ""}</div>
                    {receipts.some((r) => r.sale_id === s.id)
                      ? <div className="mt-1 text-xs text-green-700">🧾 Dekont var</div>
                      : /havale|eft/i.test(s.payment_method ?? "") && <div className="mt-1 text-xs font-medium text-amber-700">Dekont eklenmemiş</div>}
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-slate-500">Satış yok.</p>}
          </div>

          <div className="card">
            <h2 className="mb-3 text-lg font-semibold">🧾 Dekontlar</h2>
            <ReceiptGallery rows={receipts} urls={rUrls} accounts={accounts} canIgnore={me.role === "admin" || me.role === "yonetici"} customerId={Number(id)} sales={(sales ?? []).map((s) => ({ id: s.id, label: `${date(s.order_date)} · ${tl(s.amount)}` }))} />
            <details className="mt-3 text-sm" open={!receipts.length}>
              <summary className="cursor-pointer font-medium text-blue-700">Dekont ekle</summary>
              <ActionForm action={addReceipt} submitLabel="Dekontu yükle" className="mt-2 space-y-2">
                <input type="hidden" name="customer_id" value={c.id} />
                <div><label className="label">Hangi satış?</label>
                  <select name="sale_id" className="input" defaultValue={sales?.[0]?.id ?? ""}>
                    {(sales ?? []).map((s) => <option key={s.id} value={s.id}>{date(s.order_date)} · {tl(s.amount)}</option>)}
                    <option value="">Satışa bağlama (ön ödeme / kapora)</option>
                  </select></div>
                <div><label className="label">Dekonttaki tutar (boşsa satış tutarı)</label><input name="amount" inputMode="decimal" className="input" /></div>
                <AccountSelect accounts={accounts} />
                <input type="file" name="receipt" accept="image/jpeg,image/png,image/webp,application/pdf" className="block w-full text-sm" required />
              </ActionForm>
            </details>
          </div>

          <div className="card">
            <h2 className="mb-3 text-lg font-semibold">Beklenen Satış Ekle</h2>
            <ActionForm action={addExpected} submitLabel="Beklenen Satışa Ekle" className="space-y-3">
              <input type="hidden" name="customer_id" value={c.id} />
              <div className="grid grid-cols-2 gap-3">
                <div><label className="label">Beklenen tarih/saat</label><input type="datetime-local" name="expected_at" className="input" /></div>
                <div><label className="label">Tahmini tutar (₺)</label><input name="amount" inputMode="decimal" className="input" /></div>
                {staff && (
                  <div className="col-span-2"><label className="label">Satışçı</label>
                    <select name="seller_id" defaultValue={c.assigned_to ?? ""} className="input">
                      {(sellers ?? []).map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}
                    </select></div>
                )}
              </div>
              <input name="note" className="input" placeholder="Not (ör. maaş gününü bekliyor)" />
            </ActionForm>
          </div>

          {(sales?.length ?? 0) > 0 && (
            <div className="card">
              <h2 className="mb-3 text-lg font-semibold">Toplantı Planla</h2>
              <ActionForm action={addMeeting} submitLabel="Toplantıyı Plana Ekle" className="space-y-3">
                <input type="hidden" name="customer_id" value={c.id} />
                <div className="grid grid-cols-2 gap-3">
                  <div><label className="label">Tarih / saat</label><input type="datetime-local" name="scheduled_at" className="input" required /></div>
                  <div><label className="label">Konu</label><input name="note" className="input" placeholder="Görüşülecek konu" /></div>
                </div>
              </ActionForm>
            </div>
          )}

          <details className="card">
            <summary className="cursor-pointer text-lg font-semibold">💬 Ekibe sor / paylaş</summary>
            <ActionForm action={shareCustomer} submitLabel="Gönder" className="mt-3 space-y-2">
              <input type="hidden" name="customer_id" value={c.id} />
              <select name="room_id" className="input" required defaultValue="">
                <option value="" disabled>Kime?</option>
                {((myRooms ?? []) as { room_id: number; title: string | null; kind: string }[]).filter((r) => r.kind !== "announce" || me.role === "admin" || me.role === "yonetici")
                  .map((r) => <option key={r.room_id} value={r.room_id}>{r.kind === "dm" ? "👤 " : ""}{r.title}</option>)}
              </select>
              <textarea name="body" rows={2} className="input" placeholder="Örn. Bu müşteri taksit soruyor, ne önerelim?" />
              <p className="text-xs text-slate-500">Yeni birebir sohbet açmak için Mesajlar ekranını kullanın; mesaja bu data iliştirilir.</p>
            </ActionForm>
          </details>

          <div className="card border-l-4 border-green-500">
            <h2 className="mb-1 text-lg font-semibold">💳 Ödeme Bağlantısı</h2>
            <p className="mb-3 text-xs text-slate-500">Müşteriye gönderilecek tek kullanımlık ödeme sayfası. Ödeme gelince satış bu karta kendiliğinden girilir, size bildirim düşer. <b>iyzico</b>: TL, taksit seçilebilir. <b>Stripe</b>: tek çekim, müşteri tutarı TL görür (yurt dışı müşteri için USD/EUR de seçilebilir). Dövizli ödemeler satışa o günün TCMB kuruyla TL olarak girilir.</p>
            <ActionForm action={createPaymentLink} submitLabel="Bağlantı oluştur" className="space-y-3">
              <input type="hidden" name="customer_id" value={c.id} />
              <div className="grid grid-cols-2 gap-3">
                <PaymentProviderFields />
                <div><label className="label">Açıklama (isteğe bağlı)</label><input name="description" className="input" placeholder="Boşsa seçilen eğitim" /></div>
              </div>
              {me.role === "satisci" && (
                <div><label className="label">Alt tutarın altındaysa gerekçe (yöneticiye gider)</label>
                  <input name="reason" className="input" placeholder="Örn. 2. eğitimi alıyor, taksit istemiyor" /></div>
              )}
              <div><label className="label">Eğitim / paket</label>
                <div className="grid grid-cols-1 gap-1 rounded-lg border border-slate-200 p-2 text-sm md:grid-cols-2">
                  {(products ?? []).map((p) => (
                    <label key={p.id} className="flex items-center gap-2"><input type="checkbox" name="product_ids" value={p.id} /><span>{p.name}</span></label>
                  ))}
                </div></div>
            </ActionForm>
            {!!linkReqs?.length && (
              <ul className="mt-3 space-y-1 text-sm">
                {linkReqs.map((q) => (
                  <li key={q.id} className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 px-3 py-1.5">
                    <b>{tl(q.amount)}</b><span className="text-xs text-slate-500">alt tutar {tl(q.floor)}</span>
                    {q.status === "bekliyor" && <span className="pill bg-amber-100 text-amber-800">yönetici onayı bekleniyor</span>}
                    {q.status === "onaylandi" && <span className="pill bg-green-100 text-green-800">onaylandı, bağlantı aşağıda</span>}
                    {q.status === "reddedildi" && <span className="pill bg-red-100 text-red-800">onaylanmadı{q.decision_note ? `: ${q.decision_note}` : ""}</span>}
                    <span className="text-xs text-slate-500">{dateTime(q.created_at)}</span>
                  </li>
                ))}
              </ul>
            )}
            {!!links?.length && (
              <ul className="mt-4 divide-y divide-slate-100 rounded-lg border border-slate-100 text-sm">
                {links.map((l) => (
                  <li key={l.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                    <b>{l.currency && l.currency !== "TRY" ? `${Number(l.amount).toLocaleString("tr-TR")} ${l.currency}` : tl(l.amount)}</b>
                    <span className="pill">{l.provider === "stripe" ? "Stripe" : "iyzico"}</span>
                    {l.amount_try && l.currency !== "TRY" ? <span className="text-xs text-slate-500">≈ {tl(l.amount_try)}</span> : null}
                    <span className="text-slate-600">{l.description}</span>
                    {l.status === "bekliyor" && <span className="pill bg-amber-100 text-amber-800">ödeme bekleniyor</span>}
                    {l.status === "odendi" && <span className="pill bg-green-100 text-green-800">ödendi {l.paid_at ? dateTime(l.paid_at) : ""}</span>}
                    {l.status === "iptal" && <span className="pill">iptal</span>}
                    {l.status === "hata" && <span className="pill bg-red-100 text-red-800" title={l.error ?? ""}>oluşturulamadı</span>}
                    <span className="text-xs text-slate-500">{dateTime(l.created_at)}</span>
                    {l.status === "bekliyor" && l.url && (
                      <span className="ml-auto flex items-center gap-2">
                        <a href={`https://wa.me/${c.phone_norm ? "90" + c.phone_norm : ""}?text=${encodeURIComponent(`Merhaba ${c.full_name}, ödeme bağlantınız: ${l.url}`)}`} target="_blank" rel="noreferrer" className="text-xs font-medium text-green-700 hover:underline">WhatsApp&apos;ta gönder</a>
                        <a href={l.url} target="_blank" rel="noreferrer" className="text-xs text-blue-700 hover:underline">Aç</a>
                        <ActionForm action={cancelPaymentLink} submitLabel="İptal" resetOnSuccess={false} confirm="Bağlantı iptal edilsin mi?">
                          <input type="hidden" name="id" value={l.id} /><input type="hidden" name="customer_id" value={c.id} /><input type="hidden" name="provider" value={l.provider ?? "iyzico"} />
                        </ActionForm>
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <details className="card border-l-4 border-indigo-400" open={!(invoices ?? []).length && !!(sales ?? []).length}>
            <summary className="cursor-pointer text-lg font-semibold">
              🧾 Fatura bilgisi {(invoices ?? []).length ? <span className="text-sm font-normal text-slate-500">({(invoices ?? []).length} kayıt)</span> : <span className="text-sm font-normal text-amber-700">· girilmedi</span>}
            </summary>
            {!!(invoices ?? []).length && (
              <ul className="mt-3 divide-y divide-slate-100 rounded-lg border border-slate-100 text-sm">
                {((invoices ?? []) as unknown as { id: number; kind: string; title: string; tax_no: string | null; tax_office: string | null; address: string | null; email: string | null; status: string; invoice_no: string | null; created_at: string; creator: { full_name: string } | null }[]).map((v) => (
                  <li key={v.id} className="px-3 py-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <b>{v.title}</b><span className="pill">{v.kind === "kurumsal" ? "Kurumsal" : "Bireysel"}</span>
                      {v.status === "bekliyor" && <span className="pill bg-amber-100 text-amber-800">fatura bekleniyor</span>}
                      {v.status === "kesildi" && <span className="pill bg-green-100 text-green-800">kesildi{v.invoice_no ? ` · ${v.invoice_no}` : ""}</span>}
                      {v.status === "iptal" && <span className="pill">iptal</span>}
                      <span className="text-xs text-slate-500">{v.creator?.full_name} · {dateTime(v.created_at)}</span>
                    </div>
                    <div className="text-xs text-slate-600">{[v.tax_no && (v.kind === "kurumsal" ? `VKN ${v.tax_no}` : `TC ${v.tax_no}`), v.tax_office, v.address, v.email].filter(Boolean).join(" · ")}</div>
                  </li>
                ))}
              </ul>
            )}
            <ActionForm action={addInvoice} submitLabel="Fatura bilgisini kaydet ve Selen'e gönder" className="mt-3 space-y-3">
              <input type="hidden" name="customer_id" value={c.id} />
              <div className="grid grid-cols-2 gap-3">
                <div><label className="label">Fatura türü</label>
                  <select name="kind" className="input" defaultValue="bireysel"><option value="bireysel">Bireysel</option><option value="kurumsal">Kurumsal (şirket)</option></select></div>
                <div><label className="label">Hangi satış</label>
                  <select name="sale_id" className="input" defaultValue={(sales ?? [])[0]?.id ?? ""}>
                    <option value="">Seçiniz</option>
                    {(sales ?? []).map((s) => <option key={s.id} value={s.id}>{s.order_date} · {tl(s.amount)}</option>)}
                  </select></div>
                <div className="col-span-2"><label className="label">Ad soyad / şirket unvanı</label><input name="title" defaultValue={c.full_name ?? ""} className="input" required /></div>
                <div><label className="label">TC kimlik no / vergi no</label><input name="tax_no" inputMode="numeric" maxLength={11} className="input" /></div>
                <div><label className="label">Vergi dairesi (kurumsal)</label><input name="tax_office" className="input" /></div>
                <div className="col-span-2"><label className="label">Fatura adresi</label><textarea name="address" rows={2} className="input" required /></div>
                <div><label className="label">Fatura e-postası</label><input name="email" type="email" defaultValue={raw?.email ?? ""} className="input" /></div>
                <div><label className="label">Not (isteğe bağlı)</label><input name="note" className="input" /></div>
              </div>
            </ActionForm>
          </details>

          <div className="card">
            <h2 className="mb-3 text-lg font-semibold">Satış Ekle</h2>
            <ActionForm action={addSale} submitLabel="Satışı Kaydet" className="space-y-3">
              <input type="hidden" name="customer_id" value={c.id} />
              <input type="hidden" name="data_type_id" value={c.data_type_id ?? ""} />
              <div className="grid grid-cols-2 gap-3">
                <div><label className="label">Tutar (₺)</label><input name="amount" inputMode="decimal" className="input" required /></div>
                {can(me, "net") && <div><label className="label">Bize gelen (₺)</label><input name="net_amount" inputMode="decimal" className="input" placeholder="Boşsa tutar" /></div>}
                <div><label className="label">Sipariş tarihi</label><input type="date" name="order_date" defaultValue={todayIst()} className="input" /></div>
                <div><label className="label">Satış kaynağı</label>
                  <select name="sale_source_id" className="input">{L("sale_source").map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></div>
                <div><label className="label">Ödeme</label>
                  <select name="payment_method_id" className="input">{L("payment_method").map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></div>
                <div><label className="label">Taksit</label><input name="installments" inputMode="numeric" className="input" /></div>
                <div><label className="label">Banka</label>
                  <select name="bank_id" className="input" defaultValue=""><option value="">-</option>{L("bank").map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></div>
                <div><label className="label">Ödeyen</label><input name="payer_name" className="input" /></div>
                {staff && (
                  <div className="col-span-2"><label className="label">Satışçı</label>
                    <select name="seller_id" defaultValue={c.assigned_to ?? ""} className="input">
                      {(sellers ?? []).map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}
                    </select></div>
                )}
              </div>
              <div><label className="label">Eğitim / paket</label>
                <div className="grid grid-cols-1 gap-1 rounded-lg border border-slate-200 p-2 text-sm md:grid-cols-2">
                  {(products ?? []).map((p) => (
                    <label key={p.id} className="flex items-center gap-2">
                      <input type="checkbox" name="product_ids" value={p.id} />
                      <span>{p.name}{p.kind === "package" && <span className="ml-1 text-xs text-slate-500">(paket)</span>}</span>
                    </label>
                  ))}
                </div></div>
              <textarea name="note" rows={2} className="input" placeholder="Satış notu" />
              <AccountSelect accounts={accounts} required={false} />
              <div><label className="label">Dekont (Havale/EFT satışında zorunlu)</label>
                <input type="file" name="receipt" accept="image/jpeg,image/png,image/webp,application/pdf" className="block w-full text-sm" /></div>
            </ActionForm>
          </div>
        </div>
      </div>
    </div>
  );
}
