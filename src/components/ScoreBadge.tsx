// Arayana önyargı vermesin diye her seviye kırmızı ve motive edici gösterilir; ham etiket yalnız ipucunda.
const motive = (score: number) => (score >= 70 ? "Çok sıcak" : score >= 40 ? "Sıcak" : "Fırsat");

export function ScoreBadge({ score, label, big }: { score?: number | null; label?: string | null; big?: boolean }) {
  if (score == null) return <span className="text-xs text-slate-400">—</span>;
  const strong = score >= 70;
  return (
    <span title={`Yapay zekâ puanı: ${score}${label ? ` (${label})` : ""}`}
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 font-semibold ring-1 ${strong ? "bg-red-600 text-white ring-red-700" : "bg-red-100 text-red-700 ring-red-200"} ${big ? "text-base" : "text-xs"}`}>
      🔥 {score}{big ? ` · ${motive(score)}` : ""}
    </span>
  );
}
