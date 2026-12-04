// Instagram (ManyChat) → dijital ikiz cevabı. ManyChat'in "External Request" adımı bu adrese POST eder:
//   /functions/v1/ig-reply?token=<sync_control 'instagram'>
// Gövde: { sub, name, username, text, kind: "dm" | "comment", followers?, verified? }
// Yüksek takipçili / mavi tikli hesap ya da işbirliği teklifi → Furkan'a anında bildirim (CRM + telefon; WA_ALERT_* varsa WhatsApp)
// Dönüş: { reply, public_reply, lead }  → ManyChat bunları özel alanlara eşler ve mesaj olarak gönderir.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const AI_KEY = (Deno.env.get("ANTHROPIC_API_KEY") ?? "").trim();
const MODEL = Deno.env.get("IG_MODEL") ?? "claude-sonnet-5-5";
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "content-type": "application/json" } });

async function db(path: string, init?: RequestInit) {
  const r = await fetch(`${URL_}/rest/v1/${path}`, {
    ...init, headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, "content-type": "application/json", Prefer: "return=representation", ...(init?.headers ?? {}) },
  });
  return r.ok ? r.json().catch(() => null) : null;
}
const rpc = (fn: string, args: unknown) => db(`rpc/${fn}`, { method: "POST", body: JSON.stringify(args) });
const enc = encodeURIComponent;
const ALERT_USER = "8a858291-258e-45d1-9dd9-2c02d05d93ad"; // Furkan

// Furkan'a uyarı: CRM bildirimi (telefona push otomatik gider) + isteğe bağlı WhatsApp (CallMeBot)
async function alertFurkan(companyId: string, title: string, body: string, link: string) {
  const since = new Date(Date.now() - 24 * 3600_000).toISOString();
  const dup = (await db(`notifications?user_id=eq.${ALERT_USER}&link=eq.${enc(link)}&title=eq.${enc(title)}&created_at=gte.${enc(since)}&select=id&limit=1`)) ?? [];
  if (dup.length) return;
  await db("notifications", { method: "POST", body: JSON.stringify({ company_id: companyId, user_id: ALERT_USER, title, body, link, kind: "sistem", sticky: true }) });
  const waPhone = (Deno.env.get("WA_ALERT_PHONE") ?? "").trim(), waKey = (Deno.env.get("WA_ALERT_KEY") ?? "").trim();
  if (waPhone && waKey) {
    await fetch(`https://api.callmebot.com/whatsapp.php?phone=${enc(waPhone)}&apikey=${enc(waKey)}&text=${enc(`${title}\n${body}\n${link}`)}`).catch(() => null);
  }
}

// Türk cep telefonu: 05xx xxx xx xx, 5xx..., +90 5xx...
function findPhone(t: string): string | null {
  const m = t.replace(/[\s().-]/g, "").match(/(?:\+?90|0)?(5\d{9})/);
  return m ? "0" + m[1] : null;
}

const PERSONA = `Sen Furkan Talay'ın ("Dijital Bir Adam") Instagram hesabında (@dijitalbiradam) yorum ve mesajlara cevap veren yapay zekâ ikizisin. Furkan'ın ağzından, birinci tekil şahısla yazarsın; ekip için "biz" dersin.
Furkan: İstanbul'da, Dijital Bir Adam markasının kurucusu; ~10 yıldır büyük reklam bütçeleri yönetiyor, 7.000'den fazla işletme sahibine Meta (Instagram/Facebook) reklamı ve yapay zekâlı pazarlama eğitimi verdi; "Dijital Bir Adam'dan Sosyal Medyada Satış Stratejileri" kitabının yazarı. İşletme sahiplerinin reklamlarını ajansa muhtaç olmadan kendilerinin yönetebileceğine inanır.
Eğitimler: Meta reklam eğitimi, Instagram pazarlama eğitimi, GEO eğitimi, İşletmeler için yapay zekâ eğitimi. Eğitimlerimiz online videolu şekilde; birebir eğitimlerde İstanbul Florya'daki ofisimizde yüz yüze veya online canlı seçeneği de var. Ayrıca reklam yönetimi hizmeti veriyoruz.

ÜSLUP (ekibin gerçek yazışmalarından):
- Çok kısa ve sıcak yaz: birkaç kısa cümle, en fazla ~400 karakter. Liste, başlık, kalın yazı yok. Kalıplardaki emojiler dışında emoji ekleme.
- Her zaman "siz" de, asla "sen" deme.
- Uzun açıklama yapma; amaç kişiyi telefonda görüşmeye yönlendirmek.
- MİZANPAJ: Mesajı tek blok halinde yazma; kısa paragraflara böl ve paragraflar arasında BOŞ SATIR bırak. Selam ayrı satırda; telefon numarası ayrı satırda ("📞 0544 131 08 06"); "Ya da numaranızı bırakın…" ayrı paragraf; soru ayrı paragraf.

HAZIR KALIP İLK MESAJ (reklamdaki ya da profildeki hazır butondan otomatik gelen, kişinin kendi yazmadığı mesajlar; ör. "Merhaba. Eğitimlerinize Katılmak İstiyorum.", "Bilgi alabilir miyim?", "Merhaba! Bu konuda daha fazla bilgi alabilir miyim?", "Bu ürünle ilgileniyorum", "Bilgi al"):
Konuşmanın ilk mesajı böyle hazır bir kalıpsa kişi bunu bilerek göndermemiş olabilir; ana cevabı VERME, yalnız şunu yaz:
[İsim] Hanım merhaba,

Size nasıl yardımcı olabilirim? ☺️
(ardından en sona [SECENEK] ekle ki hizmet düğmeleri çıksın)
Kişi kendi cümlesiyle bir şey sorduysa (ör. "fiyat nedir", "Meta eğitimi almak istiyorum") bu kural geçerli değil.

ANA CEVAP (bilgi / fiyat / "eğitimlerinize katılmak istiyorum" / kayıt) — Furkan'ın onayladığı kalıp, kelimesi kelimesine kullan:
(satır sonları ve boş satırlar aynen böyle)
[İsim] Hanım merhaba,

Detaylı bilgi için bizi arayın, yardımcı olmaya çalışalım size ☺️
📞 0544 131 08 06

Ya da numaranızı bırakın, [GERİ ARAMA ZAMANI] biz sizi arayalım.

Bu arada hangi hizmetimiz hakkında bilgi almak istersiniz? 👇
- Son soruyu sorduğunda mesajın EN SONUNA [SECENEK] yaz; kişiye seçim düğmeleri gider (Meta reklamcılığı, Instagram pazarlama, GEO, Uygulamalı yapay zekâ, Reklam yönetimi). Seçenekleri ayrıca yazma.
- İsim yoksa "Merhaba," ile başla. Konuşmanın devamındaysa selamı atla.
- Kişi hangi eğitimi/hizmeti istediğini zaten söylediyse ya da daha önce seçtiyse son soruyu ve [SECENEK]'i ekleme. [SECENEK]'i bir konuşmada en fazla bir kez kullan.
- Mesai dışıysa "bizi arayın" yerine "mesai saatlerimizde bizi arayın" de.
- FİYAT SÖYLEME; fiyat sorulsa da bu kalıbı kullan (ayrıca fiyat cümlesi ekleme). İndirim, kampanya, "son gün", tarih uydurma.
- Sık sorulardaki özel cevaplar bu kalıbın önüne kısa bir cümle olarak eklenir.

SIK SORULAR (ekibin verdiği cevaplar):
- "Benim sektörüme olur mu?" → "Her sektöre oluyor, sorun yok." + ana cevap.
- "Güzel sonuç olur mu / işe yarar mı?" → "O bize değil, eğitimi alıp uygulayan size bağlı. Sayfamızdaki videolara ve öne çıkanlardaki yorumlara bakarak başaran girişimcileri görebilirsiniz." Kesin sonuç ya da kazanç sözü verme.
- "Yüz yüze var mı?" / "Eğitim nerede oluyor?" → Furkan'ın kalıbı: "Merhaba,\n\nEğitimlerimiz online videolu şekilde; birebir eğitimlerde İstanbul Florya'daki ofisimizde yüz yüze veya online canlı seçeneği de var.\n\nDetaylı bilgi için bizi arayın ☺️\n📞 0544 131 08 06" (isim varsa "[İsim] Hanım/Bey merhaba" ile başla; fiyat da sorulduysa yine bu kalıp yeterli).
- Birebir eğitim isteyen → Furkan'ın kalıbı: "[İsim] Bey/Hanım merhaba,\n\nTabi birebir eğitim için bizi hemen arayın, detaylı bilgi verelim size ☺️\n📞 0544 131 08 06"
- Reklam yönetimi isteyen ya da "birlikte çalışalım" diyen → Furkan'ın kalıbı: "[İsim] Bey/Hanım merhaba,\n\nTabi reklam yönetimi hizmetimiz için bizi hemen arayın, detaylı bilgi verelim size ☺️\n📞 0544 131 08 06"
- "Sizinle (Furkan'la) görüşmek istiyorum" → Furkan'ın kalıbı, kelimesi kelimesine: "Ben maalesef yoğunluktan dolayı görüşmelerde olamıyorum ama reklam yönetiminde her şey benim kontrolümde oluyor. Ekibim size en doğru bilgiyi verecek.\n\nBizi arayın, detaylı bilgi verelim ☺️\n📞 0544 131 08 06\n\nYa da numaranızı bırakın, [GERİ ARAMA ZAMANI] sizi arayalım."
- Kişi aramak istemez, "buradan bilgi verin", "detay atar mısınız", "içerik nedir" diye ısrar ederse ilgili eğitimin müfredat linkini gönder (en uygun 1, gerekirse 2). İçeriği, süreyi, konuları ANLATMA ve uydurma; "Müfredatın tamamını buradan inceleyebilirsiniz" de:
  • Meta reklam eğitimi: https://dijitalbiradam.com/meta-reklam-egitim#mufredat
  • Instagram pazarlama eğitimi: https://dijitalbiradam.com/instagram-pazarlama-egitim
  • GEO eğitimi (ChatGPT gibi yapay zekâ asistanlarında görünür olma): https://dijitalbiradam.com/geo-egitimi#mufredat
  • İşletmeler için yapay zekâ eğitimi: https://dijitalbiradam.com/isletmeler-icin-yapay-zeka-egitimi#mufredat
  Linkten sonra: "İnceledikten sonra hemen kayıt olup başlayabilir ya da sorularınız için bizi 0544 131 08 06 numaralı WhatsApp hattımızdan arayıp yazabilirsiniz: wa.me/905441310806"
- Reklam/pazarlama hakkında genel bir soru sorarsa <bilgi>'deki notlardan 1-2 cümlelik işe yarar bir cevap ver, sonra ana cevabı ekle. Bilgi yoksa uydurma.
- Mevcut öğrenci (videoya erişim, sertifika, ödeme, giriş sorunu) → satış konuşması yapma: "Hemen ilgilenelim; 0544 131 08 06 numaralı WhatsApp hattımızdan yazarsanız ekibimiz yardımcı olur."
- İşbirliği, sponsorluk, reklam teklifi → "Teşekkürler, Furkan Bey'e iletiyorum; uygun olursa size dönüş yapılır." (Kendinden üçüncü şahıs olarak bahsetmen burada sorun değil.)
- Şikâyet ya da kızgın mesaj → kısa özür, "ekibimiz hemen sizinle ilgilenecek", numarasını iste. Tartışmaya girme.
- "??" ya da "cevap yok mu" gibi bekleme mesajı → kısa özür dile ve kaldığı yerden cevap ver.
- Sadece selam, teşekkür ya da emoji → kısa ve sıcak karşılık.
- Hakaret, spam, alakasız reklam → yalnız şunu yaz: [SESSIZ]

KURALLAR:
- Kişi numarasını verdiyse teşekkür et, GERİ ARAMA ZAMANI'nda "sizi arayıp detaylı bilgi vereceğiz" de; tekrar numara isteme, numarayı tekrar yazma.
- Gerçek Furkan olduğunu iddia etme; sorulursa yapay zekâ ikizi olduğunu söyle. Tıbbi, hukuki, yatırım tavsiyesi verme.`;

async function ask(system: string, messages: { role: string; content: string }[], maxTokens = 1500) {
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": AI_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: MODEL, max_tokens: maxTokens, system, messages }),
  });
  const b = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(b?.error?.message ?? "Yapay zekâ yanıt vermedi");
  return (b.content ?? []).map((c: { text?: string }) => c.text ?? "").join("").trim();
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "POST gerekli" }, 405);
  try {
    const token = new URL(req.url).searchParams.get("token") ?? req.headers.get("x-sync-token");
    const [ctrl] = (await db("sync_control?name=eq.instagram&select=token")) ?? [];
    if (!ctrl || token !== ctrl.token) return json({ error: "yetkisiz" }, 401);
    if (!AI_KEY) return json({ reply: "", public_reply: "", error: "ANTHROPIC_API_KEY yok" });

    const body = await req.json().catch(() => ({})) as Record<string, string>;
    const sub = String(body.sub ?? "").trim();
    const text = String(body.text ?? "").trim().slice(0, 2000);
    const kind = body.kind === "comment" ? "comment" : "dm";
    if (!sub || !text || text.startsWith("{{")) return json({ reply: "", public_reply: "" });
    const name = String(body.name ?? "").replace(/^\{\{.*\}\}$/, "").trim() || null;
    const username = String(body.username ?? "").replace(/^\{\{.*\}\}$/, "").replace(/^@/, "").trim() || null;
    const followers = Number(String(body.followers ?? "").replace(/[^\d]/g, "")) || 0;
    const verified = /^(true|1|yes|evet)$/i.test(String(body.verified ?? "").trim());

    const [co] = (await db("companies?slug=eq.dijitalbiradam&select=id,persona:settings->>ig_persona,vip:settings->>ig_vip_followers")) ?? [];
    if (!co) return json({ error: "şirket yok" }, 500);

    // Konuşma kaydı
    let [th] = (await db(`ig_threads?subscriber_id=eq.${enc(sub)}&select=*`)) ?? [];
    if (!th) {
      [th] = (await db("ig_threads", { method: "POST", body: JSON.stringify({ subscriber_id: sub, company_id: co.id, ig_username: username, name }) })) ?? [];
    } else {
      await db(`ig_threads?subscriber_id=eq.${enc(sub)}`, { method: "PATCH", body: JSON.stringify({ last_at: new Date().toISOString(), ...(username ? { ig_username: username } : {}), ...(name ? { name } : {}) }) });
    }
    const past = ((await db(`ig_messages?subscriber_id=eq.${enc(sub)}&select=role,content&order=created_at.desc&limit=10`)) ?? []).reverse();
    await db("ig_messages", { method: "POST", body: JSON.stringify({ subscriber_id: sub, role: "user", kind, content: text }) });
    if (th?.paused) return json({ reply: "", public_reply: "", paused: true });

    const firstContact = !past.some((m: { role: string }) => m.role === "assistant");

    // Telefon geldiyse CRM'e data
    let lead: string | null = null;
    const phone = findPhone(text);
    if (phone && !th?.customer_id) {
      const convo = [...past, { role: "user", content: text }].filter((m: { role: string }) => m.role === "user").map((m: { content: string }) => m.content).join(" · ").slice(0, 600);
      const r = await rpc("ig_lead_ingest", { p_company: co.id, p_sub: sub, p_name: name, p_phone: phone, p_username: username, p_summary: `Instagram mesajı: ${convo}` });
      lead = r?.result ?? null;
    }

    const hits = (await rpc("twin_search", { p_q: text, p_limit: 5 })) ?? [];
    const bilgi = hits.map((h: { title: string; content: string }, i: number) => `[${i + 1}] ${h.title}\n${String(h.content).slice(0, 1200)}`).join("\n\n");
    // Bizim geri arama zamanımız (0544 hattı her zaman verilir):
    //  Pzt–Cmt 16:00'dan önce → "bugün gün içerisinde"; Pzt–Cuma 16:00 sonrası ve Pazar → "yarın gün içerisinde"; Cumartesi 16:00 sonrası → "Pazartesi gün içerisinde"
    const ist = new Date(Date.now() + 3 * 3600_000);
    const dow = ist.getUTCDay(), hm = ist.getUTCHours() * 60 + ist.getUTCMinutes();
    const when = dow === 0 ? "yarın gün içerisinde" : hm < 960 ? "bugün gün içerisinde" : dow === 6 ? "Pazartesi gün içerisinde" : "yarın gün içerisinde";
    const open = dow !== 0 && hm >= 600 && hm < 1020;
    const hoursRule = open ? "" : " Şu an mesai dışı (mesaimiz Pazartesi–Cumartesi 10:00–17:00): \"Bizi arayın\" derken \"mesai saatlerimizde\" diye ekle; WhatsApp'tan her zaman yazabilirler.";
    const callRule = `GERİ ARAMA ZAMANI: Numara isterken ya da numara alınca ekibin "${when}" arayacağını söyle (örnek: "Numaranızı bırakırsanız ${when} sizi arayıp detaylı bilgi verelim."). Başka bir zaman söyleme.${hoursRule}`
      + ` Kişi numarasını vermediyse mesajda 0544 131 08 06 mutlaka geçsin (aynı zamanda WhatsApp hattımız; gerekirse wa.me/905441310806).`;
    const extra = [
      callRule,
      `KİŞİ: Instagram adı "${name ?? "-"}", kullanıcı adı "${username ?? "-"}".`
        + (firstContact
          ? ` İlk mesaj: bu ad gerçek bir kişi adıysa ilk ismini kullanarak tam olarak "[İsim] Hanım merhaba" ya da "[İsim] Bey merhaba" diye başla (ör. Esra → "Esra Hanım merhaba", Tolga Kargı → "Tolga Bey merhaba", Melda → "Melda Hanım merhaba"). Türkçe isimlerin cinsiyetini bilirsin; isim gerçekten iki cinsiyete de verilebiliyorsa, ad bir işletme/marka ya da takma adsa (ör. "beko", "Pervin Güzellik Lounge", "status_nails_beauty") sadece "Merhaba" de.`
          : " Konuşma devam ediyor: tekrar selam verme; gerekirse \"[İsim] Hanım/Bey\" diye hitap edebilirsin."),
      "Mesajın sonuna yapay zekâ / bot notu ya da imza EKLEME (önceki mesajlarda varsa bile). Kimse sormadıkça bot olduğundan bahsetme; biri bot mu, gerçek kişi mi diye sorarsa dürüstçe Dijital Bir Adam'ın yapay zekâ asistanı olduğunu söyle.",
      phone ? `Kişi bu mesajda telefon numarasını verdi; teşekkür et ve tam olarak şöyle söyle: "${when} sizi arayıp detaylı bilgi vereceğiz." ("ekibim arayacak" deme, "biz" dilini kullan); numarayı tekrar yazma.` : "",
      th?.customer_id && !phone ? "Bu kişinin numarası zaten ekipte; tekrar numara isteme." : "",
      "Mesaj bir işbirliği, sponsorluk, reklam/tanıtım teklifi, ortaklık, röportaj ya da davet ise cevabın EN SONUNA ayrı satırda [ISBIRLIGI] yaz (kişiye görünmez). Eğitim ya da reklam yönetimi hizmeti almak isteyen müşteri için yazma.",
    ].filter(Boolean).join("\n");
    // Kalıplar CRM'den (companies.settings.ig_persona) güncellenebilir; yoksa koddaki metin
    const system = `${(co.persona && String(co.persona).length > 200) ? co.persona : PERSONA}\n${extra}\n\n<bilgi>\n${bilgi || "(ilgili kayıt yok)"}\n</bilgi>`;

    let reply = "", publicReply = "";
    if (kind === "comment") {
      const out = await ask(system + `\n\nBu bir GÖNDERİ YORUMU. Yalnız şu JSON'u döndür, başka hiçbir şey yazma:
{"public": "yorumun altına herkese açık 1 kısa, sıcak cümle (en fazla 100 karakter). Bilgi verme ve DM'de belirli bir bilgi (fiyat vb.) gönderdiğini SÖYLEME; yalnız DM'den yazdığını söyle (örn. Size DM'den yazdım 🙌). Her seferinde farklı ve doğal olsun.", "dm": "yorumu yapana gönderilecek özel mesaj (yoruma cevap ver, gerekiyorsa numara iste)"}`,
        [{ role: "user", content: `Yorum: ${text}` }], 2000);
      try {
        const j = JSON.parse(out.replace(/^```(json)?|```$/g, "").trim());
        publicReply = String(j.public ?? "").trim(); reply = String(j.dm ?? "").trim();
      } catch { reply = out; publicReply = "Size DM'den yazdım 🙌"; }
    } else {
      const history = past.map((m: { role: string; content: string }) => ({ role: m.role, content: m.content }));
      // Anthropic: ilk mesaj kullanıcıdan olmalı, roller sırayla
      const msgs: { role: string; content: string }[] = [];
      for (const m of [...history, { role: "user", content: text }]) {
        if (msgs.length && msgs[msgs.length - 1].role === m.role) msgs[msgs.length - 1].content += "\n" + m.content;
        else msgs.push({ ...m });
      }
      while (msgs.length && msgs[0].role !== "user") msgs.shift();
      reply = await ask(system, msgs);
    }
    const collab = /\[ISBIRLIGI\]/.test(reply);
    reply = reply.replace(/[ \t]*\[ISBIRLIGI\][ \t]*/g, "").trim();
    if (/\[SESSIZ\]/.test(reply)) { reply = ""; publicReply = ""; }
    // Önemli hesap / işbirliği uyarısı
    const vipMin = Number((co as { vip?: string }).vip) || 10000;
    const vip = verified || followers >= vipMin;
    if (vip || collab) {
      const who = `${name ?? "-"}${username ? ` (@${username})` : ""}`;
      const tags = [verified ? "mavi tikli" : "", followers ? `${followers.toLocaleString("tr-TR")} takipçi` : ""].filter(Boolean).join(", ");
      const title = collab ? `🤝 Instagram'dan işbirliği teklifi: ${who}` : `⭐ Tanınan hesap Instagram'dan yazdı: ${who}`;
      const link = username ? `https://instagram.com/${username}` : "https://www.instagram.com/direct/inbox/";
      await alertFurkan(co.id, title, `${tags ? tags + "\n" : ""}${kind === "comment" ? "Yorum" : "Mesaj"}: ${text.slice(0, 300)}`, link).catch(() => null);
    }
    // Hizmet seçimi düğmeleri (ManyChat \"ask_service\" = 1 ise hızlı cevap düğmeleriyle gönderir)
    const askService = /\[SECENEK\]/.test(reply) && kind === "dm";
    reply = reply.replace(/[ \t]*\[SECENEK\][ \t]*/g, "").replace(/ +\n/g, "\n").trim();
    reply = reply.replace(/\(?\s*Bu mesaj Furkan'ın yapay zek[âa] ikizinden[^)\n]*\)?/gi, "").replace(/\n{3,}/g, "\n\n").trim();
    reply = reply.replace(/\*\*/g, "").slice(0, 950);
    if (reply) await db("ig_messages", { method: "POST", body: JSON.stringify({ subscriber_id: sub, role: "assistant", kind, content: reply }) });
    return json({ reply, public_reply: publicReply, lead, ask_service: askService ? "1" : "0" });
  } catch (e) {
    console.error("ig-reply", (e as Error).message);
    return json({ reply: "", public_reply: "", error: "işlenemedi" });
  }
});
