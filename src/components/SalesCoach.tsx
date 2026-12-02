import ActionForm from "@/components/ActionForm";
import { dateTime } from "@/lib/format";

export type CoachAdvice = {
  ozet?: string; hedef?: string; acilis?: string; sorular?: string[];
  urun?: { ad?: string; neden?: string }; itirazlar?: { itiraz: string; cevap: string }[];
  kapanis?: string; sonraki_arama?: string; dikkat?: string; cevap?: string; sektor_ipucu?: string; ornek?: string;
};
export type CoachRow = { mode: "pre" | "post"; question: string | null; advice: CoachAdvice; created_at: string };

type Action = (state: { ok?: string; error?: string } | null, form: FormData) => Promise<{ ok?: string; error?: string } | null>;

/** Satış koçu: aramadan önce hazırlık + son görüşmeye göre sonraki arama önerisi. */
// Yapay zekâ bazen liste yerine metin/nesne döndürüyor: sayfa çökmesin diye her alanı güvenli biçime çevir
const txt = (v: unknown): string | undefined =>
  v == null || v === "" ? undefined : typeof v === "string" ? v : typeof v === "object" ? Object.values(v as object).map((x) => txt(x)).filter(Boolean).join(" — ") : String(v);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : v == null || v === "" ? [] : typeof v === "string" ? v.split(/\n+/).filter(Boolean) : typeof v === "object" ? Object.values(v as object) : [v]);
function clean(a: CoachAdvice | null | undefined): CoachAdvice | undefined {
  if (!a || typeof a !== "object") return undefined;
  const r = a as Record<string, unknown>;
  const urun = r.urun && typeof r.urun === "object" ? r.urun as Record<string, unknown> : typeof r.urun === "string" ? { ad: r.urun } : undefined;
  return {
    ozet: txt(r.ozet), hedef: txt(r.hedef), acilis: txt(r.acilis), kapanis: txt(r.kapanis), sonraki_arama: txt(r.sonraki_arama),
    dikkat: txt(r.dikkat), cevap: txt(r.cevap), sektor_ipucu: txt(r.sektor_ipucu), ornek: txt(r.ornek),
    sorular: list(r.sorular).map((q) => txt(q)).filter((q): q is string => !!q),
    urun: urun ? { ad: txt(urun.ad), neden: txt(urun.neden) } : undefined,
    itirazlar: list(r.itirazlar).map((x) => x && typeof x === "object"
      ? { itiraz: txt((x as Record<string, unknown>).itiraz) ?? "", cevap: txt((x as Record<string, unknown>).cevap) ?? "" }
      : { itiraz: "", cevap: txt(x) ?? "" }).filter((x) => x.itiraz || x.cevap),
  };
}

export default function SalesCoach({ customerId, last, action }: { customerId: number; last: CoachRow | null; action: Action }) {
  const a = clean(last?.advice);
  return (
    <div className="card border-l-4 border-emerald-500">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">🎯 Satış koçu</h2>
        {last && (
          <span className="pill">
            {last.mode === "post" ? "Son görüşmeye göre sonraki arama" : "Arama öncesi hazırlık"} · {dateTime(last.created_at)}
          </span>
        )}
      </div>

      {a ? (
        <div className="space-y-3 text-sm">
          {last?.question && <p className="rounded-lg bg-slate-50 p-2 text-slate-600"><span className="font-medium">Sorunuz:</span> {last.question}</p>}
          {a.cevap && <p className="rounded-lg bg-emerald-50 p-3 text-slate-800"><span className="font-semibold">Koçun cevabı:</span> {a.cevap}</p>}
          {a.ozet && <p className="text-slate-700">{a.ozet}</p>}
          {(a.sektor_ipucu || a.ornek) && (
            <div className="grid gap-3 md:grid-cols-2">
              {a.sektor_ipucu && <Box title="🏪 Sektörüne özel">{a.sektor_ipucu}</Box>}
              {a.ornek && <Box title="🏆 Başarılı öğrenci örneği">{a.ornek}</Box>}
            </div>
          )}
          <div className="grid gap-3 md:grid-cols-2">
            {a.hedef && <Box title="🎯 Bu aramanın hedefi">{a.hedef}</Box>}
            {a.sonraki_arama && <Box title="📅 Ne zaman aranmalı">{a.sonraki_arama}</Box>}
            {a.acilis && <Box title="💬 Açılış cümlesi"><span className="italic">&ldquo;{a.acilis}&rdquo;</span></Box>}
            {a.urun?.ad && <Box title="📦 Önerilecek eğitim"><span className="font-medium">{a.urun.ad}</span>{a.urun.neden && <> — {a.urun.neden}</>}</Box>}
          </div>
          {!!a.sorular?.length && (
            <div><div className="mb-1 font-semibold">❓ Sorulacak sorular</div>
              <ul className="list-disc space-y-0.5 pl-5">{a.sorular.map((q, i) => <li key={i}>{q}</li>)}</ul></div>
          )}
          {!!a.itirazlar?.length && (
            <div><div className="mb-1 font-semibold">🛡 Olası itirazlar</div>
              <div className="space-y-2">{a.itirazlar.map((x, i) => (
                <div key={i} className="rounded-lg border border-slate-200 p-2">
                  {x.itiraz && <div className="text-slate-500">&ldquo;{x.itiraz}&rdquo;</div>}
                  <div className="mt-0.5">→ {x.cevap}</div>
                </div>))}</div></div>
          )}
          {a.kapanis && <Box title="✅ Kapanış">{a.kapanis}</Box>}
          {a.dikkat && <p className="text-amber-700">⚠️ {a.dikkat}</p>}
          <p className="text-xs text-slate-400">Yapay zekâ önerisidir; fiyat ve kampanyaları her zaman güncel listeden söyleyin.</p>
        </div>
      ) : (
        <p className="text-sm text-slate-500">Aramadan önce koçtan hazırlık alın. Görüşme notunu kaydettiğinizde koç bir sonraki arama için kendiliğinden öneri hazırlar.</p>
      )}

      <ActionForm action={action} submitLabel="🎯 Aramadan önce öneri al" className="mt-4 space-y-2 border-t border-slate-100 pt-3">
        <input type="hidden" name="customer_id" value={customerId} />
        <textarea name="question" rows={2} className="input" placeholder="Koça sorun (isteğe bağlı): ör. &quot;Fiyatı yüksek buldu, ne diyeyim?&quot; ya da &quot;Kuaför, hangi eğitimi önereyim?&quot;" />
      </ActionForm>
    </div>
  );
}

function Box({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-lg bg-slate-50 p-3">
      <div className="mb-0.5 text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</div>
      <div className="text-slate-800">{children}</div>
    </div>
  );
}
