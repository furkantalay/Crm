import Link from "next/link";
import { getMe } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import ActionForm from "@/components/ActionForm";
import Avatar from "@/components/Avatar";
import ThemeToggle from "@/components/ThemeToggle";
import { BADGE } from "@/lib/badges";
import { dateTime } from "@/lib/format";
import { saveLook } from "./actions";

const COLORS = ["#f43f5e", "#f97316", "#f59e0b", "#10b981", "#14b8a6", "#3b82f6", "#6366f1", "#a855f7", "#ec4899", "#0f172a"];

export default async function ProfilePage() {
  const me = await getMe();
  const supabase = await createClient();
  const [{ data: p }, { data: badges }] = await Promise.all([
    supabase.from("profiles").select("avatar_url, color").eq("id", me.id).single(),
    supabase.from("seller_badges").select("badge, note, created_at").eq("user_id", me.id).order("created_at", { ascending: false }).limit(50),
  ]);
  return (
    <div className="max-w-2xl space-y-4">
      <h1 className="text-3xl font-bold">👤 Profilim</h1>
      <div className="card flex items-center gap-4">
        <Avatar name={me.full_name} url={p?.avatar_url} color={p?.color} size={72} />
        <div><div className="text-xl font-bold">{me.full_name}</div><div className="text-sm text-slate-500">Fotoğrafın ve rengin Satış Duvarı&apos;nda ve ekip listelerinde görünür.</div></div>
      </div>

      <div className="card">
        <h2 className="mb-3 font-semibold">Fotoğraf ve renk</h2>
        <ActionForm action={saveLook} submitLabel="Kaydet" resetOnSuccess={false} className="space-y-3">
          <div><label className="label">Profil fotoğrafı (JPG/PNG, en fazla 3 MB)</label><input type="file" name="photo" accept="image/jpeg,image/png,image/webp" className="input" /></div>
          <div>
            <label className="label">Rengin</label>
            <div className="flex flex-wrap gap-2">
              {COLORS.map((c) => (
                <label key={c} className="cursor-pointer">
                  <input type="radio" name="color" value={c} defaultChecked={p?.color === c} className="peer sr-only" />
                  <span className="block h-9 w-9 rounded-full ring-2 ring-transparent ring-offset-2 peer-checked:ring-slate-900" style={{ background: c }} />
                </label>
              ))}
            </div>
          </div>
          {p?.avatar_url && <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="clear" value="1" /> Fotoğrafı kaldır</label>}
        </ActionForm>
      </div>

      <div className="card">
        <h2 className="mb-3 font-semibold">Görünüm</h2>
        <ThemeToggle />
        <p className="mt-2 text-xs text-slate-500">Bildirim sesleri için <Link href="/bildirimler" className="underline">Bildirimler</Link> sayfasına bakın. Telefonda tam ekran uygulama gibi kullanmak için tarayıcı menüsünden &ldquo;Ana ekrana ekle&rdquo;yi seçin.</p>
      </div>

      <div className="card">
        <h2 className="mb-3 font-semibold">🏅 Rozet geçmişim</h2>
        {badges?.length ? (
          <ul className="space-y-1 text-sm">
            {badges.map((b, i) => (
              <li key={i} className="flex justify-between gap-2">
                <span>{BADGE[b.badge]?.icon} {BADGE[b.badge]?.label}{b.badge === "seri" && b.note ? ` (${b.note} gün)` : b.note && b.badge === "haftanin_yildizi" ? ` (${b.note})` : ""}</span>
                <span className="text-xs text-slate-500">{dateTime(b.created_at)}</span>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-slate-500">Henüz rozet yok. İlk rozetin bir satış uzağında! 💪</p>}
      </div>
    </div>
  );
}
