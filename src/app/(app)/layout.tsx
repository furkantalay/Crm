import { Suspense } from "react";
import Link from "next/link";
import { can, canExpenses, getMe } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { dateTime, statusLabel, todayIst } from "@/lib/format";
import NavLinks from "@/components/NavLinks";
import IdleLogout from "@/components/IdleLogout";
import PageFocus from "@/components/PageFocus";
import NotificationWatcher from "@/components/NotificationWatcher";
import PushSetup from "@/components/PushSetup";
import MorningBrief, { type BriefItems } from "@/components/MorningBrief";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const me = await getMe();
  const supabase = await createClient();

  const [{ data: ann }, { count: unread }, { data: chatRooms }, { data: brief }] = await Promise.all([
    supabase.from("announcements").select("body, created_at, author:profiles(full_name)")
      .eq("is_active", true).order("created_at", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("notifications").select("id", { count: "exact", head: true }).is("read_at", null),
    supabase.rpc("chat_my_rooms"),
    supabase.from("morning_briefs").select("id, items").eq("user_id", me.id).eq("day", todayIst()).is("acked_at", null).maybeSingle(),
  ]);
  const { data: liveBrief } = brief ? await supabase.rpc("my_brief_items") : { data: null };
  const expenses = await canExpenses();
  const chatUnread =((chatRooms ?? []) as { unread: number }[]).reduce((t, r) => t + (r.unread || 0), 0);

  const r = me.role;
  const staff = r !== "satisci";
  const manager = r === "admin" || r === "yonetici";
  const analyst = r === "analist";
  const viewer = manager || analyst;
  const items = [
    { href: "/asistan", label: analyst ? "📋 Görev takibi" : "🤖 Asistan", show: viewer },
    { href: "/basari", label: "🏆 Başarı hikâyeleri", show: manager },
    { href: "/analiz", label: "🔎 Analiz", show: r === "admin" || analyst },
    { href: "/ikiz", label: "🧠 Dijital İkiz", show: r === "admin" },
    { href: "/reklam-kocu", label: "🎯 Reklam Koçu", show: r === "admin" },
    { href: "/kampanyalar", label: "📣 Kampanya → Satış", show: r === "admin" || r === "yonetici" || analyst },
    { href: "/gun-sonu", label: "📊 Gün sonu", show: r === "admin" || analyst },
    { href: "/bugun", label: "Bugünüm", show: r === "satisci" },
    { href: "/gorevler", label: "Görevlerim", show: r !== "admin" && !analyst },
    { href: "/sicak-liste", label: "🔥 Sıcak liste", show: r === "satisci" || viewer },
    { href: "/", label: "Panel", show: true },
    { href: "/satis-duvari", label: "🎉 Satış Duvarı", show: r === "satisci" || r === "dataci" || viewer },
    { href: "/profil", label: "👤 Profilim", show: true },
    { href: "/ekip", label: "Ekip Durumu", show: viewer },
    { href: "/izinler", label: "🏖 İzinler", show: viewer },
    { href: "/dagitim", label: "Data Dağıtımı", show: manager },
    { href: "/havuz", label: "🗂️ Data havuzu", show: r === "admin" || r === "yonetici" || r === "dataci" || analyst },
    { href: "/datalar", label: "Datalar", show: true },
    { href: "/mesajlar", label: "Mesajlar", show: true },
    { href: "/satislar", label: "Satışlar", show: true },
    { href: "/dekontlar", label: "🧾 Dekontlar", show: viewer },
    { href: "/odeme-onay", label: "🟠 Ödeme onayları", show: viewer },
    { href: "/faturalar", label: "🧾 Faturalar", show: manager || r === "dataci" || analyst },
    { href: "/harcamalar", label: "💸 Şirket Harcamaları", show: expenses },
    { href: "/aramalar", label: "Aramalar", show: true },
    { href: "/beklenen-satislar", label: "Beklenen Satışlar", show: true },
    { href: "/toplantilar", label: "Toplantı Planı", show: true },
    { href: "/memnuniyet", label: "Memnuniyet", show: true },
    { href: "/aktarim", label: "Toplu Aktarım", show: staff && !analyst },
    { href: "/reklam-yonetimi", label: "Reklam Yönetimi", show: can(me, "ads") },
    { href: "/raporlar", label: "Raporlar", show: staff },
    { href: "/primler", label: "Primler", show: viewer && can(me, "prim") },
    { href: "/iyzico", label: "iyzico", show: (r === "admin" || r === "yonetici" || r === "dataci" || analyst) && can(me, "iyzico") },
    { href: "/notlar", label: "Notlar", show: staff && !analyst },
    { href: "/egitimler", label: "Eğitimler", show: manager },
    { href: "/kullanicilar", label: "Kullanıcılar", show: manager && can(me, "users") },
    { href: "/ayarlar", label: "Ayarlar", show: manager },
    { href: "/teknik-kontrol", label: "Teknik Kontrol", show: r === "admin" || r === "teknik" || r === "yonetici" },
    { href: "/loglar", label: "Loglar", show: r === "admin" || r === "teknik" },
    { href: "/yedekler", label: "Yedekler", show: r === "admin" || r === "teknik" },
  ].filter((i) => i.show).map(({ href, label }) => ({ href, label }));

  const logoutMinutes = me.auto_logout_enabled ? (me.auto_logout_minutes ?? me.company.default_logout_minutes) : null;
  const author = (ann?.author as unknown as { full_name: string } | null)?.full_name;

  return (
    <div className="min-h-screen">
      <IdleLogout minutes={logoutMinutes} />
      <Suspense fallback={null}><PageFocus /></Suspense>
      <NotificationWatcher meId={me.id} />
      <PushSetup userId={me.id} companyId={me.company_id} />
      <header className="bg-slate-900 text-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-4 px-4 py-3">
          <Link href="/" className="text-xl font-bold">CRM</Link>
          <div className="order-last w-full md:order-none md:w-auto md:flex-1"><NavLinks items={items} /></div>
          <div className="ml-auto flex items-center gap-4 text-sm md:ml-0">
            <Link href="/mesajlar" title="Mesajlar" className="text-slate-300 hover:text-white">
              💬 {chatUnread ? <span className="rounded-full bg-red-500 px-1.5 text-xs text-white">{chatUnread}</span> : null}
            </Link>
            <Link href="/bildirimler" title="Bildirimler" className="text-slate-300 hover:text-white">
              🔔 {unread ? <span className="rounded-full bg-red-500 px-1.5 text-xs text-white">{unread}</span> : 0}
            </Link>
            <span className="hidden text-slate-300 sm:inline">{me.full_name} / {statusLabel(me)}</span>
            <a href="/cikis" className="text-slate-300 hover:text-white">Çıkış</a>
          </div>
        </div>
      </header>
      {ann && (
        <div className="border-b border-amber-200 bg-amber-50">
          <div className="mx-auto max-w-7xl px-4 py-2 text-sm text-amber-900">
            <b>Not:</b> {ann.body}
            <span className="ml-2 text-xs text-amber-700">{author} / {dateTime(ann.created_at)}</span>
          </div>
        </div>
      )}
      <main className="mx-auto max-w-7xl px-4 py-6">
        {brief && <MorningBrief id={brief.id} items={(liveBrief ?? brief.items) as BriefItems} />}
        {children}
      </main>
    </div>
  );
}
