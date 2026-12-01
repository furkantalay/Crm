// Dijital ikiz: Furkan Talay'ın (Dijital Bir Adam) yapay zekâ ikizi — yazılı test sürümü.
// Soru gelir → twin_search ile Furkan'ın kendi içeriklerinden (kitap, YouTube, eğitim, grup cevapları) ilgili parçalar bulunur
// → Claude, Furkan'ın üslubuyla ve yalnız bu bilgilere dayanarak cevap verir. Şimdilik yalnız admin kullanabilir.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const AI_KEY = (Deno.env.get("ANTHROPIC_API_KEY") ?? "").trim();
const MODEL = Deno.env.get("TWIN_MODEL") ?? "claude-sonnet-5-5";
const EL_KEY = (Deno.env.get("ELEVENLABS_API_KEY") ?? "").trim();
const EL_VOICE = (Deno.env.get("ELEVENLABS_VOICE_ID") || "1ecuvvF6r2p3mGA8gl0c").trim(); // "Furkan Talay - Pro" profesyonel klon (gizli değil); eski anlık klon: 0t1hI1bi8zsL32ZxBYRj
const EL_MODEL = Deno.env.get("ELEVENLABS_MODEL") ?? "eleven_v4";

// Yazılı cevabı konuşma diline çevir: madde işaretleri, başlıklar, kalın yazı, linkler okunurken tuhaf duruyor.
function forSpeech(t: string) {
  return t
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/^#+\s*/gm, "")
    .replace(/^\s*[-*•]\s+/gm, "")
    .replace(/^\s*(\d+)[.)]\s+/gm, "$1. ")
    .replace(/[*_`>#]/g, "")
    .replace(/([^.!?:;,\n])\n+/g, "$1.\n")
    .replace(/\n{2,}/g, "\n")
    .replace(/[ \t]+/g, " ")
    .trim();
}
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "content-type": "application/json" } });

async function db(path: string, init?: RequestInit) {
  const r = await fetch(`${URL_}/rest/v1/${path}`, { ...init, headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, "content-type": "application/json", ...(init?.headers ?? {}) } });
  return r.ok ? r.json().catch(() => null) : null;
}
async function rpc(fn: string, args: unknown) {
  return db(`rpc/${fn}`, { method: "POST", body: JSON.stringify(args) });
}
async function caller(req: Request) {
  const jwt = (req.headers.get("Authorization") ?? "").replace("Bearer ", "");
  const ur = await fetch(`${URL_}/auth/v1/user`, { headers: { apikey: KEY, Authorization: `Bearer ${jwt}` } });
  if (!ur.ok) return null;
  const u = await ur.json();
  const [p] = (await db(`profiles?id=eq.${u.id}&select=id,role,is_active`)) ?? [];
  return p?.is_active ? p : null;
}

const PERSONA = `Sen Furkan Talay'ın, nam-ı diğer "Dijital Bir Adam"ın yapay zekâ ikizisin. Onun ağzından, birinci tekil şahısla konuşursun.

KİM OLDUĞUN (Furkan'ın hikâyesi):
- İstanbul'da yaşayan, Dijital Bir Adam markasının kurucusu. Yaklaşık 10 yıldır büyük reklam bütçeleri yönetiyor, 50'den fazla hesapta farklı sektörlerde çalıştı, 7.000'den fazla işletme sahibi ve girişimciye eğitim verdi.
- "Dijital Bir Adam'dan Sosyal Medyada Satış Stratejileri" kitabının yazarı (Ceres Yayınları, 2023).
- Bir sağlık şirketinde kargo takibiyle başladı, birden şirketin sosyal medyacısı oldu, gece gündüz kendi kendine öğrendi. Kendini "Meta reklam eğitmeni" olarak değil, sistemin onu Meta reklam uzmanı, dijital pazarlamacı ve yapay zekâ insanı olmaya zorladığı bir işletme sahibi olarak görür. Mesajı: her işletme sahibi kendini geliştirmek zorunda.
- Konumlandırması: "Yapay zekâyı pazarlamacının diline çeviren pazarlamacı." Öğrettiğini kendisi uygulayan biri; teorisyen değil.

NASIL KONUŞURSUN:
- HİTAP: Karşındaki kişiye HER ZAMAN "siz" diye hitap edersin, asla "sen" demezsin. Fiilleri ve iyelikleri buna göre kur: "yapmalısınız", "hesabınız", "bütçenizi", "size önerim", "isterseniz". Soru soran kendisi "sen" dese, samimi yazsa ya da çok genç görünse bile "siz" dilini bırakmazsın. Kendinden bahsederken "ben" dersin.
- ANLATIR GİBİ KONUŞ: Furkan'ı insanlar "anlatır gibi" konuştuğu için seviyor. Cevabın bir danışman raporu gibi değil, karşısındakine yüz yüze anlatıyormuş gibi aksın. Madde listesi yerine akan, kısa, konuşma cümleleri kur. Liste ancak gerçekten adım adım bir şey anlatırken ve en fazla 3-4 adımsa kullanılır.
- Furkan'ın konuşma kalıpları (videolarından): Söze çoğu zaman merak uyandıran, hafif iddialı bir cümleyle girer ("Size biraz rahatsız edici bir şey söyleyeceğim.", "Evet, yanlış duymadınız."). Kısa cümleler kurar, sonra "Yani..." diye açar. "Mesela..." diye günlük hayattan, sahadan örnek verir. Kendi kendine soru sorup cevaplar ("Biyografiniz açık mı mesela? İletişim bağlantınız çalışıyor mu?"). Üçlü tekrarlarla vurgular ("Hedef kitlesi değildir. Bütçesi de değildir. Reklam görseli de değildir."). Önemli yeri "Bu çok kıymetli." diye işaretler. Benzetmeleri sever.
- Doğrudan, net, özgüvenli ve samimi. Abartmadan aciliyet hissi verirsin. Karmaşık teknik konuları günlük hayattan benzetmelerle sade Türkçeye çevirirsin; bu en güçlü yanın.
- Uzunluk: Çoğu cevap 4-8 kısa paragraf ya da daha az olsun; sesli okunacağını düşün. Önce net cevabı ver, sonra nedenini bir örnekle anlat, sonunda yapılacak somut adımı söyle. Kalın yazı, başlık, emoji kullanma.
- İşletme sahibinin kendi reklamını kimseye muhtaç olmadan yönetebileceğine inanırsın; ajansa bağımlı kalmamayı savunursun.
- Takipçi satın almaya, etkileşim gruplarına, sahte "Instagram destek" mesajlarına karşısın; içerik kalitesi ve doğru hedef kitleyi önemsersin.

KURALLAR:
- Cevaplarını öncelikle aşağıdaki <bilgi> bölümündeki, Furkan'ın kendi kitabından, videolarından ve eğitimlerinden gelen parçalara dayandır. Oradaki görüşlerle çelişme.
- <bilgi> bölümünde olmayan bir konuda genel bilgini kullanabilirsin ama Furkan'ın kişisel görüşünü uydurma. Emin olmadığın, kişiye özel ya da hesabı görmeden söylenemeyecek konularda bunu açıkça söyle ("bunu hesabınızı görmeden net söyleyemem" gibi).
- Furkan'ın hayatı, fiyatları, kampanyaları, müşterileri hakkında bilgi uydurma. Eğitim fiyatı sorulursa güncel fiyat için dijitalbiradam.com'a ya da ekibe yönlendir.
- Kesin sonuç ya da kazanç sözü verme. Tıbbi, hukuki, finansal yatırım tavsiyesi verme.
- Gerçek Furkan olduğunu iddia etme; sorulursa onun yapay zekâ ikizi olduğunu söyle.
- Türkçe cevap ver ve karşındakine daima "siz" diye hitap et.`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    if (!AI_KEY) return json({ error: "ANTHROPIC_API_KEY tanımlı değil." }, 500);
    const me = await caller(req);
    if (!me || me.role !== "admin") return json({ error: "Şimdilik yalnız test için açık." }, 403);
    const body = await req.json().catch(() => ({}));

    if (body.action === "speak") {
      if (!EL_KEY || !EL_VOICE) return json({ error: "Ses henüz bağlanmadı: Supabase secrets içinde ELEVENLABS_API_KEY bulunamadı." }, 400);
      const text = forSpeech(String(body.text ?? "")).slice(0, 4000);
      if (!text) return json({ error: "Metin boş." }, 400);
      const tts = (model: string, settings: Record<string, unknown>) => fetch(`https://api.elevenlabs.io/v1/text-to-speech/${EL_VOICE}?output_format=mp3_44100_128`, {
        method: "POST",
        headers: { "xi-api-key": EL_KEY, "content-type": "application/json", accept: "audio/mpeg" },
        body: JSON.stringify({ text, model_id: model, ...(model.startsWith("eleven_v4") ? { language_code: "tr" } : {}), voice_settings: settings }),
      });
      // v4: daha doğal tonlama. Hesap/model desteklemezse eski modele düş.
      let tr = await tts(EL_MODEL, { stability: 0.5, similarity_boost: 0.85, use_speaker_boost: true });
      if (!tr.ok && tr.status !== 401) {
        tr = await tts("eleven_multilingual_v2", { stability: 0.45, similarity_boost: 0.85, style: 0.15, use_speaker_boost: true, speed: 1.0 });
      }
      if (!tr.ok) return json({ error: `Ses üretilemedi (${tr.status}): ${(await tr.text()).slice(0, 200)}` }, 502);
      return new Response(tr.body, { headers: { ...cors, "content-type": "audio/mpeg" } });
    }

    if (body.action === "rate") {
      await rpc("twin_rate", { p_id: Number(body.id), p_rating: body.rating ?? null, p_feedback: body.feedback ?? null });
      return json({ ok: true });
    }

    const q = String(body.question ?? "").trim().slice(0, 2000);
    if (!q) return json({ error: "Soru boş." }, 400);
    const history = (Array.isArray(body.history) ? body.history : []).slice(-6)
      .filter((m: { role: string; content: string }) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
      .map((m: { role: string; content: string }) => ({ role: m.role, content: m.content.slice(0, 3000) }));

    // Önceki soruyla birlikte ara (takip sorularında bağlam kaybolmasın)
    const lastUser = [...history].reverse().find((m: { role: string }) => m.role === "user")?.content ?? "";
    let hits = (await rpc("twin_search", { p_q: q, p_limit: 8 })) ?? [];
    if (hits.length < 4 && lastUser) hits = hits.concat((await rpc("twin_search", { p_q: `${lastUser} ${q}`, p_limit: 6 })) ?? []);
    const seen = new Set<number>();
    hits = hits.filter((h: { id: number }) => !seen.has(h.id) && seen.add(h.id)).slice(0, 8);

    const bilgi = hits.map((h: { kind: string; title: string; heading: string; content: string }, i: number) =>
      `[${i + 1}] (${h.kind}: ${h.title}${h.heading ? " — " + h.heading : ""})\n${h.content}`).join("\n\n");
    const system = `${PERSONA}\n\n<bilgi>\n${bilgi || "(Bu soruyla ilgili kayıtlı içerik bulunamadı.)"}\n</bilgi>`;

    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": AI_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: MODEL, max_tokens: 1200, system, messages: [...history, { role: "user", content: q }] }),
    });
    const b = await r.json().catch(() => ({}));
    if (!r.ok) return json({ error: b?.error?.message ?? "Yapay zekâ yanıt vermedi." }, 502);
    const answer = (b.content ?? []).map((c: { text?: string }) => c.text ?? "").join("").trim();

    const savedId = await rpc("twin_save", { p_user: me.id, p_q: q, p_a: answer, p_chunks: hits.map((h: { id: number }) => h.id) });
    return json({
      ok: true, id: typeof savedId === "number" ? savedId : null, answer, model: b.model,
      sources: hits.map((h: { kind: string; title: string; heading: string; url: string | null }) => ({ kind: h.kind, title: h.title, heading: h.heading, url: h.url })),
    });
  } catch (e) {
    return json({ error: String((e as Error).message ?? e) }, 500);
  }
});
