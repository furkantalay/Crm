import Link from "next/link";
import { getMe } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { todayIst, dateTime } from "@/lib/format";
import MorningBrief, { type BriefItems } from "@/components/MorningBrief";

export default async function MorningPage() {
  const me = await getMe();
  const supabase = await createClient();
  const { data: b } = await supabase.from("morning_briefs").select("id, items, acked_at, created_at")
    .eq("user_id", me.id).eq("day", todayIst()).maybeSingle();
  const { data: live } = b ? await supabase.rpc("my_brief_items") : { data: null };
  const items = (live ?? b?.items) as BriefItems;
  return (
    <div className="space-y-4">
      <h1 className="text-3xl font-bold">Sabah listesi</h1>
      {!b && <p className="text-sm text-slate-600">Bugünün listesi saat 10:00&apos;da hazırlanır. Açık işlerin için <Link href="/asistan" className="text-blue-700 hover:underline">Asistan</Link>&apos;a bak.</p>}
      {b && !b.acked_at && (items.mine.length > 6
        ? <MorningBrief id={b.id} items={items} full />
        : <p className="text-sm text-slate-600">Bugünün listesi yukarıda. Göz attıktan sonra &quot;Okudum&quot;a bas.</p>)}
      {b?.acked_at && <p className="text-sm text-slate-600">✅ Bugünün listesini {dateTime(b.acked_at)} tarihinde onayladın. Güncel işler: <Link href="/asistan" className="text-blue-700 hover:underline">Asistan</Link>.</p>}
    </div>
  );
}
