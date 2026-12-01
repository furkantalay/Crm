import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import TwinChat from "./TwinChat";

export default async function IkizPage() {
  await requireRole(["admin"]);
  const supabase = await createClient();
  const { data } = await supabase.rpc("twin_stats");
  const s = (data ?? {}) as { sources?: { kind: string; n: number; chunks: number }[]; conversations?: number; liked?: number; disliked?: number };
  const label: Record<string, string> = { kitap: "📕 Kitap", youtube: "▶️ YouTube", egitim: "🎓 Eğitim", telegram: "💬 Telegram", soru: "❓ Soru-cevap" };
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div>
        <h1 className="text-3xl font-bold">🧠 Dijital İkiz <span className="align-middle text-sm font-normal text-amber-700">test · yalnız sen</span></h1>
        <p className="text-slate-600">Kendi içeriklerinle eğitilen yapay zekâ ikizin. Soru sor, cevapları 👍/👎 ile puanla; beğenmediklerine &quot;ben olsam şöyle derdim&quot; notu bırak, ikizi buna göre düzelteceğiz.</p>
        <div className="mt-2 flex flex-wrap gap-2 text-xs">
          {(s.sources ?? []).map((x) => <span key={x.kind} className="rounded-full bg-slate-100 px-2 py-1">{label[x.kind] ?? x.kind}: {x.n} kaynak · {x.chunks} parça</span>)}
          <span className="rounded-full bg-slate-100 px-2 py-1">💬 {s.conversations ?? 0} soru · 👍 {s.liked ?? 0} · 👎 {s.disliked ?? 0}</span>
        </div>
      </div>
      <TwinChat />
    </div>
  );
}
