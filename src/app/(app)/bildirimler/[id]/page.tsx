import Link from "next/link";
import { notFound } from "next/navigation";
import { getMe } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { dateTime } from "@/lib/format";

// Bildirimin / raporun tam metni. Telefon bildirimine dokununca buraya gelinir.
export default async function NotificationDetail({ params }: { params: Promise<{ id: string }> }) {
  const me = await getMe();
  const { id } = await params;
  const supabase = await createClient();
  const { data: n } = await supabase.from("notifications").select("id, title, body, link, customer_id, read_at, created_at")
    .eq("id", Number(id)).eq("user_id", me.id).maybeSingle();
  if (!n) notFound();
  if (!n.read_at) await supabase.from("notifications").update({ read_at: new Date().toISOString() }).eq("id", n.id);
  const link = n.link && n.link !== "/" && !n.link.startsWith("/bildirimler") ? n.link : null;

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Link href="/bildirimler" className="text-sm text-blue-700 hover:underline">← Tüm bildirimler</Link>
      <article className="card space-y-3">
        <h1 className="text-xl font-bold leading-snug">{n.title}</h1>
        <p className="text-xs text-slate-500">{dateTime(n.created_at)}</p>
        {n.body && <div className="whitespace-pre-wrap text-[15px] leading-relaxed text-slate-800">{n.body}</div>}
      </article>
      <div className="flex flex-wrap gap-2">
        {link && <Link href={link} className="btn">İlgili sayfayı aç →</Link>}
        {n.customer_id && <Link href={`/datalar/${n.customer_id}`} className="btn-light">Dataya git</Link>}
      </div>
    </div>
  );
}
