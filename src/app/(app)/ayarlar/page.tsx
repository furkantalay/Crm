import Link from "next/link";
import { can, PERMS, requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import ActionForm from "@/components/ActionForm";
import { addLookup, saveCompany, updateLookup, saveManagerPerms, saveCoachVoice, saveReceiptAccounts, saveMinPrices, saveTeamGoal, saveSellerGoals } from "./actions";
import { receiptAccounts } from "@/lib/receipts";

const CATS: Record<string, string> = {
  data_type: "Data tipleri", contact_status: "Görüşme durumları", sale_source: "Satış kaynakları",
  payment_method: "Ödeme yöntemleri", bank: "Bankalar", sector: "Sektörler",
};

export default async function SettingsPage() {
  const me = await requireRole(["admin", "yonetici"]);
  const supabase = await createClient();
  const goalMonth = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" }).slice(0, 7);
  const nextMonth = (() => { const [y, m] = goalMonth.split("-").map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`; })();
  const [{ data: company }, { data: lookups }, { data: webformUrl }, { data: products }, { data: webOrderUrl }, { data: goalSellers }, { data: sGoals }, { data: igUrl }] = await Promise.all([
    supabase.from("companies").select("name, default_logout_minutes, settings").single(),
    supabase.from("lookups").select("id, category, label, sort_order, is_active, is_won").order("sort_order"),
    me.role === "admin" ? supabase.rpc("webform_url") : Promise.resolve({ data: null }),
    supabase.from("products").select("id, name, list_price, min_price").eq("is_active", true).order("list_price", { ascending: false }),
    me.role === "admin" ? supabase.rpc("web_order_url") : Promise.resolve({ data: null }),
    supabase.from("profiles").select("id, full_name").eq("role", "satisci").eq("is_active", true).neq("full_name", "WEB").order("full_name"),
    supabase.from("seller_goals").select("user_id, month, amount").in("month", [`${goalMonth}-01`, `${nextMonth}-01`]),
    me.role === "admin" ? supabase.rpc("instagram_url") : Promise.resolve({ data: null }),
  ]);

  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-bold">Sistem Ayarları</h1>

      <div className="card">
        <h2 className="mb-1 text-lg font-semibold">Şirket ve Genel Hareketsizlik Süresi</h2>
        <p className="mb-3 text-sm text-slate-600">Genel süre, otomatik çıkışı açık olup kişiye özel süresi boş bırakılan kullanıcılara uygulanır. Kişi bazlı ayarlar <Link href="/kullanicilar" className="underline">Kullanıcılar</Link> ekranında.</p>
        {me.role === "admin" ? (
          <ActionForm action={saveCompany} submitLabel="Kaydet" resetOnSuccess={false} className="flex flex-wrap items-end gap-3">
            <div><label className="label">Şirket adı</label><input name="name" defaultValue={company?.name ?? ""} className="input" /></div>
            <div><label className="label">Genel süre (dakika)</label><input name="default_logout_minutes" defaultValue={company?.default_logout_minutes ?? 30} inputMode="numeric" className="input w-32" /></div>
          </ActionForm>
        ) : <p className="text-sm">Genel süre: <b>{company?.default_logout_minutes} dk</b> (yalnız admin değiştirebilir)</p>}
      </div>

      {me.role === "admin" && webformUrl && (
        <div className="card">
          <h2 className="mb-1 text-lg font-semibold">🔗 Web formu bağlantısı (sistemler.io)</h2>
          <p className="mb-2 text-sm text-slate-600">
            sistemler.io → Otomasyon → başvuru formu için iş akışı: tetikleyici <b>Form gönderildi</b>, eylem <b>Webhook</b>, yöntem POST, adres aşağıdaki bağlantı.
            Form gelir gelmez CRM&apos;e data olarak düşer ve dağıtılır; aynı kişi Google Sheet&apos;ten de gelirse tekrar oluşmaz. Bağlantıyı kimseyle paylaşmayın.
          </p>
          <input readOnly value={String(webformUrl)} className="input font-mono text-xs" />
        </div>
      )}

      {me.role === "admin" && igUrl && (
        <div className="card">
          <h2 className="mb-1 text-lg font-semibold">📸 Instagram otomatik cevap bağlantısı (ManyChat)</h2>
          <p className="mb-2 text-sm text-slate-600">
            ManyChat → akış içinde <b>Action → External Request</b>, yöntem <b>POST</b>, adres aşağıdaki bağlantı. Body (JSON):
            {" "}<code className="text-xs">{`{"sub":"{{user_id}}","name":"{{full_name}}","username":"{{ig_username}}","text":"{{last_input_text}}","kind":"dm"}`}</code>
            {" "}— yorum akışında <code className="text-xs">&quot;kind&quot;:&quot;comment&quot;</code>. Response mapping: <code className="text-xs">$.reply</code> → ai_reply, <code className="text-xs">$.public_reply</code> → ai_public.
            Bağlantıyı kimseyle paylaşmayın.
          </p>
          <input readOnly value={String(igUrl)} className="input font-mono text-xs" />
        </div>
      )}

      {me.role === "admin" && (() => {
        const goals = ((company?.settings as Record<string, unknown> | null)?.team_goals ?? {}) as Record<string, number>;
        const now = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" }).slice(0, 7);
        return (
          <div className="card">
            <h2 className="mb-1 text-lg font-semibold">🎯 Aylık ekip hedefi</h2>
            <p className="mb-3 text-sm text-slate-600">Herkesin ana ekranında ve ofis ekranında dolan çubuk olarak görünür. Satışçılar yalnız yüzdeyi görür; %50, %75 ve %100&apos;de herkese kutlama gider. Tutarı boş bırakıp kaydederseniz o ayın hedefi kalkar.</p>
            <ActionForm action={saveTeamGoal} submitLabel="Kaydet" resetOnSuccess={false} className="flex flex-wrap items-end gap-3">
              <div><label className="label">Ay</label><input type="month" name="month" defaultValue={now} className="input" /></div>
              <div><label className="label">Hedef (₺)</label><input name="amount" inputMode="numeric" defaultValue={goals[now] ?? ""} className="input w-40" /></div>
            </ActionForm>
            {Object.keys(goals).length > 0 && <div className="mt-2 text-xs text-slate-500">Kayıtlı: {Object.entries(goals).sort().map(([m, v]) => `${m}: ${Number(v).toLocaleString("tr-TR")} ₺`).join(" · ")}</div>}
          </div>
        );
      })()}

      {(me.role === "admin" || me.role === "yonetici") && (
        <div className="card">
          <h2 className="mb-1 text-lg font-semibold">⭐ Satışçıların kişisel hedefleri</h2>
          <p className="mb-3 text-sm text-slate-600">Ekip hedefinin yanında her satışçının kendi aylık hedefi. Satışçı yalnız kendi hedefini ve ilerlemesini ana ekranında görür; %50 ve %100&apos;de kendisine kutlama gelir. Boş bırakılan kişinin o ayki hedefi kalkar.</p>
          <div className="grid gap-4 md:grid-cols-2">
            {[goalMonth, nextMonth].map((m) => (
              <ActionForm key={m} action={saveSellerGoals} submitLabel={`${m} hedeflerini kaydet`} resetOnSuccess={false} className="space-y-2 rounded-lg bg-slate-50 p-3">
                <input type="hidden" name="month" value={m} />
                <div className="text-sm font-semibold">{m}</div>
                {(goalSellers ?? []).map((u) => (
                  <div key={u.id} className="flex items-center justify-between gap-2">
                    <span className="text-sm">{u.full_name}</span>
                    <input name={`g_${u.id}`} inputMode="numeric" placeholder="ör. 500000" className="input w-36"
                      defaultValue={(sGoals ?? []).find((g) => g.user_id === u.id && g.month === `${m}-01`)?.amount ?? ""} />
                  </div>
                ))}
              </ActionForm>
            ))}
          </div>
        </div>
      )}

      {me.role === "admin" && webOrderUrl && (
        <div className="card">
          <h2 className="mb-1 text-lg font-semibold">🛒 Web sitesi satışları (sistemler.io)</h2>
          <p className="mb-2 text-sm text-slate-600">
            sistemler.io → Otomasyon → <b>CRM - Web satışı aktar</b> iş akışında Webhook eyleminin adresi bu bağlantı olmalı.
            Siteden ödeme gelince CRM&apos;e <b>WEB</b> satışı olarak düşer (aynı ödeme iki kez girilmez). Bağlantıyı kimseyle paylaşmayın.
          </p>
          <input readOnly value={String(webOrderUrl)} className="input font-mono text-xs" />
        </div>
      )}

      {me.role === "admin" && (
        <div className="card">
          <h2 className="mb-1 text-lg font-semibold">🟠 Eğitim alt tutarları (ödeme bağlantısı)</h2>
          <p className="mb-3 text-sm text-slate-600">
            Satışçı ödeme bağlantısını istediği tutarda oluşturabilir. Tutar seçilen eğitimlerin alt tutarları toplamının altındaysa
            bağlantı oluşmaz, yönetici onayına düşer (Ödeme onayları ekranı). Boş bırakılan eğitimde sınır yoktur.
          </p>
          <ActionForm action={saveMinPrices} submitLabel="Kaydet" resetOnSuccess={false} className="space-y-2">
            <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
              {(products ?? []).map((p) => (
                <div key={p.id} className="flex items-center gap-2">
                  <input type="hidden" name="pid" value={p.id} />
                  <span className="flex-1 text-sm">{p.name} <span className="text-xs text-slate-500">(liste {Number(p.list_price ?? 0).toLocaleString("tr-TR")} ₺)</span></span>
                  <input name="min" defaultValue={p.min_price ?? ""} inputMode="decimal" placeholder="Alt tutar ₺" className="input w-32" />
                </div>
              ))}
            </div>
          </ActionForm>
        </div>
      )}

      {me.role === "admin" && (
        <div className="card">
          <h2 className="mb-1 text-lg font-semibold">🏦 Havale hesapları (dekont kontrolü)</h2>
          <p className="mb-3 text-sm text-slate-600">
            Dekont yüklenirken paranın geldiği hesap buradan seçilir. Yapay zekâ dekonttaki alıcı adında &ldquo;ayırt edici kelime&rdquo;yi arar;
            IBAN son 4 hane girilirse onu da karşılaştırır. Tutmazsa dekont &ldquo;Uyuşmuyor&rdquo; olur ve size bildirim gelir.
          </p>
          <ActionForm action={saveReceiptAccounts} submitLabel="Kaydet" resetOnSuccess={false} className="space-y-2">
            {[...receiptAccounts(me), { key: `h${Date.now()}`, name: "", match: "", bank: "", iban_last4: "" }].map((a, i) => (
              <div key={a.key} className="grid grid-cols-2 gap-2 md:grid-cols-4">
                <input type="hidden" name="key" value={a.key} />
                <div><label className="label">{i === receiptAccounts(me).length ? "Yeni hesap (isteğe bağlı)" : "Hesap adı"}</label><input name="name" defaultValue={a.name} className="input" /></div>
                <div><label className="label">Ayırt edici kelime</label><input name="match" defaultValue={a.match ?? ""} placeholder="ör. talay" className="input" /></div>
                <div><label className="label">Banka</label><input name="bank" defaultValue={a.bank ?? ""} className="input" /></div>
                <div><label className="label">IBAN son 4 hane</label><input name="iban_last4" defaultValue={a.iban_last4 ?? ""} inputMode="numeric" maxLength={4} className="input" /></div>
              </div>
            ))}
          </ActionForm>
        </div>
      )}

      {me.role === "admin" && (
        <div className="card">
          <h2 className="mb-1 text-lg font-semibold">🎯 Satış koçunun dili</h2>
          <p className="mb-3 text-sm text-slate-600">Satış koçu satışçılara önerilerini bu felsefe ve konuşma tarzıyla verir: ne sattığınız, hangi argümanları kullandığınız, nasıl konuştuğunuz. Değiştirdiğinizde bir sonraki öneriden itibaren geçerli olur.</p>
          <ActionForm action={saveCoachVoice} submitLabel="Kaydet" resetOnSuccess={false} className="space-y-2">
            <textarea name="coach_voice" rows={14} className="input font-mono text-xs" defaultValue={String((me.company?.settings as Record<string, unknown> | null)?.coach_voice ?? "")} placeholder="Ör: Kişinin reklamlarını kimseye ihtiyacı kalmadan kendisinin yönetmesini satıyoruz..." />
          </ActionForm>
        </div>
      )}


      {me.role === "admin" && (
        <div className="card">
          <h2 className="mb-1 text-lg font-semibold">Yönetici yetkileri</h2>
          <p className="mb-3 text-sm text-slate-600">Yönetici rolündeki kullanıcıların (ör. MERVE) neleri görebileceğini seçin. Admin her şeyi görür. İstediğiniz zaman değiştirebilirsiniz.</p>
          <ActionForm action={saveManagerPerms} submitLabel="Kaydet" resetOnSuccess={false} className="space-y-2">
            {PERMS.map((p) => {
              const on = can({ ...me, role: "yonetici" }, p.key);
              return (
                <label key={p.key} className="flex items-start gap-2 text-sm">
                  <input type="checkbox" name={p.key} value="1" defaultChecked={on} className="mt-1" />
                  <span><b>{p.label}</b><span className="block text-xs text-slate-500">{p.hint}</span></span>
                </label>
              );
            })}
          </ActionForm>
        </div>
      )}

      <div className="card">
        <h2 className="mb-1 text-lg font-semibold">Listeler</h2>
        <p className="mb-4 text-sm text-slate-600">Formlardaki seçenekler buradan yönetilir. Kullanılan bir değer silinmez; pasife alınınca yeni kayıtlarda görünmez ama eski kayıtlarda kalır. Görüşme durumlarında &quot;satış&quot; işaretli durum, satış girilince otomatik atanır.</p>
        <div className="grid gap-6 lg:grid-cols-2">
          {Object.entries(CATS).map(([cat, title]) => {
            const items = (lookups ?? []).filter((l) => l.category === cat);
            return (
              <div key={cat} className="rounded-lg border border-slate-200 p-3">
                <h3 className="mb-2 font-semibold">{title}</h3>
                <ul className="space-y-1">
                  {items.map((l) => (
                    <li key={l.id}>
                      <ActionForm action={updateLookup} submitLabel="Kaydet" resetOnSuccess={false} className="flex flex-wrap items-center gap-2">
                        <input type="hidden" name="id" value={l.id} />
                        <input name="sort_order" defaultValue={l.sort_order} className="input w-14" title="Sıra" />
                        <input name="label" defaultValue={l.label} className="input min-w-32 flex-1" />
                        {l.is_won && <span className="pill bg-green-100 text-green-800">satış</span>}
                        <label className="flex items-center gap-1 text-xs"><input type="checkbox" name="is_active" value="1" defaultChecked={l.is_active} /> aktif</label>
                      </ActionForm>
                    </li>
                  ))}
                  {!items.length && <li className="text-sm text-slate-500">Henüz değer yok.</li>}
                </ul>
                <ActionForm action={addLookup} submitLabel="Ekle" className="mt-2 flex flex-wrap items-center gap-2">
                  <input type="hidden" name="category" value={cat} />
                  <input name="label" placeholder="Yeni değer" className="input min-w-32 flex-1" />
                  {cat === "contact_status" && <label className="flex items-center gap-1 text-xs"><input type="checkbox" name="is_won" value="1" /> satış durumu</label>}
                </ActionForm>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
