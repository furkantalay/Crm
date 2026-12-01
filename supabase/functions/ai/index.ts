// Yapay zekâ (Claude)
//  action "ping"    (x-sync-token): anahtar çalışıyor mu
//  action "score"   (x-sync-token, cron 2 dk): sıradaki dataları toplu puanlar (1-100, sıcak/ılık/soğuk, sektör grubu, gerekçe, sonraki adım)
//  action "note"    (oturum): { customer_id, text, statuses } → sesli notu düzenli nota çevirir (durum, geri arama zamanı), puanı günceller
//  action "assistant" (oturum, admin/yönetici): { text, people } → serbest metni görevlere/notlara böler
//  action "summary" (oturum): { customer_id } → not geçmişi özeti + puan + sonraki adım (yalnızca datayı görebilen kullanıcı)
//  action "eod_advice" (x-sync-token, gün sonu cron'u tetikler): { company_id, day, notify? } → kanıta dayalı yarın tavsiyeleri
//  action "receipt_check" (oturum ya da x-sync-token): { receipt_id } → dekontu okur (tutar, tarih, gönderen, işlem no), kayıtla karşılaştırır
//  action "coach"   (oturum): { customer_id, mode: "pre"|"post", question? } → satış koçu tavsiyesi (sales_coach tablosuna kaydedilir)
// Modele soyad, telefon, e-posta GÖNDERİLMEZ (koçta yalnız hitap için ilk ad gider).
import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const AI_KEY = (Deno.env.get("ANTHROPIC_API_KEY") ?? "").trim();
const MODEL = Deno.env.get("AI_MODEL") ?? "claude-haiku-5-5";
// Günde bir kez çalışan gün sonu analizi için daha güçlü model (hata olursa MODEL'e düşer)
const EOD_MODEL = Deno.env.get("AI_EOD_MODEL") ?? "claude-sonnet-5-5";
const h = { apikey: KEY, Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" };
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-sync-token",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

async function db(path: string, init: RequestInit = {}) {
  const r = await fetch(`${URL_}/rest/v1/${path}`, { ...init, headers: { ...h, ...(init.headers ?? {}) } });
  const t = await r.text();
  if (!r.ok) throw new Error(`${path}: ${t}`);
  return t ? JSON.parse(t) : null;
}
const rpc = (fn: string, args: unknown) => db(`rpc/${fn}`, { method: "POST", body: JSON.stringify(args) });

async function caller(req: Request) {
  const jwt = (req.headers.get("Authorization") ?? "").replace("Bearer ", "");
  const ur = await fetch(`${URL_}/auth/v1/user`, { headers: { apikey: KEY, Authorization: `Bearer ${jwt}` } });
  if (!ur.ok) return null;
  const u = await ur.json();
  const [p] = await db(`profiles?id=eq.${u.id}&select=id,company_id,role,is_active`);
  return p?.is_active ? { ...p, jwt } : null;
}

async function claude(system: string, user: string, maxTokens: number, tool?: { name: string; schema: unknown }, model = MODEL) {
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": AI_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({
      model, max_tokens: maxTokens, system, messages: [{ role: "user", content: user }],
      // Büyük modeller zorunlu araç seçimini desteklemiyor: onlarda "auto" + talimat
      ...(tool ? { tools: [{ name: tool.name, description: "Sonucu kaydet", input_schema: tool.schema }],
        tool_choice: model === MODEL ? { type: "tool", name: tool.name } : { type: "auto" } } : {}),
    }),
  });
  const b = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Claude ${r.status}: ${b?.error?.message ?? "hata"}`);
  const blocks = (b.content ?? []) as any[];
  return { text: blocks.map((c) => c.text ?? "").join(""), input: blocks.find((c) => c.type === "tool_use")?.input, model: b.model };
}

const ITEM = {
  type: "object",
  properties: {
    id: { type: "integer" }, score: { type: "integer", minimum: 1, maximum: 100 },
    label: { type: "string", enum: ["sıcak", "ılık", "soğuk"] }, group: { type: "string" },
    reason: { type: "string" }, next: { type: "string" },
  },
  required: ["id", "score", "label", "group", "reason", "next"],
};

const CONTEXT = `Dijital Bir Adam; işletme sahiplerine Meta (Instagram/Facebook) reklamcılığı ve sosyal medyadan satış eğitimleri satan bir şirket.
Datalar reklam formlarından gelen başvurulardır; satışçılar telefonla arayıp eğitim satar. Genel dönüşüm oranı her datada "genel_donusum_yuzde" olarak verilir.
Puan = bu kişinin önümüzdeki 30 günde eğitim satın alma olasılığı (1-100). Ölçüt:
- Satın almış ya da durumu "kazanıldı" ise puan yine yüksek olabilir ama "next" alanı ek satış/teşekkür olmalı.
- Notlarda bütçe, istek, "düşüneceğim", "eşime danışayım", "ödeme günü", "fiyat sordu" gibi sıcak işaretler puanı artırır.
- "İstemiyor", "yanlış numara", "ilgilenmiyor", "ulaşılamadı" (tekrar tekrar), "aramayın" puanı düşürür.
- Yeni ve hiç aranmamış başvuru: başvuru tazeliği önemlidir (bugün/dün = ortanın üstü). Birden çok başvuru (basvuru_sayisi>1) ilgiyi gösterir.
- Sektör: işletmesi olan, reklamla müşteri bulabilecek sektörler (güzellik, klinik, diyetisyen, emlak, e-ticaret, eğitim, restoran vb.) daha olumlu; öğrenci/çalışan/işletmesi yok gibi işaretler olumsuz.
- sektor_gecmisi: aynı sektörden son 1 yılda gelen data ve satış sayısı (az sayıda veride fazla önemseme).
label: 70+ "sıcak", 40-69 "ılık", altı "soğuk".
group: sektörü kısa standart bir gruba indir (ör. "Güzellik & Estetik", "Sağlık & Klinik", "Diyet & Spor", "Emlak", "E-ticaret", "Eğitim & Danışmanlık", "Yeme-İçme", "Hizmet", "Perakende", "Diğer").
reason: tek cümle, satışçıya hitap eden sade Türkçe. next: satışçının yapacağı tek somut adım (en fazla 15 kelime).`;


const COACH = `Sen Dijital Bir Adam'ın deneyimli satış koçusun. Satışçılar seni telefonla eğitim satarken kullanır.
Tavsiyen somut, kısa ve hemen söylenebilir olmalı: satışçının ağzından doğal Türkçe cümleler, "siz" diliyle.
Kurallar:
- Datadaki gerçek bilgiye dayan (sorun_ihtiyac, ilgilendiği eğitim, sektör, notlar, aramalar). Bilmediğin şeyi uydurma.
- Ürün önerisi yalnızca verilen ürün listesinden olsun; kişinin sorununa en uygun olanı ve nedenini söyle.
- Fiyat, indirim, garanti, tarih UYDURMA. Fiyat listesi yoksa "güncel fiyatı ve ödeme seçeneklerini siz söyleyin" de.
- Baskı, yalan, sahte aciliyet önerme. "Aramayın", "istemiyor" gibi notlar varsa bunu saygıyla belirt ve aramamayı öner.
- satiscinin_sorusu doluysa "cevap" alanı ZORUNLU: önce o soruya doğrudan, söylenecek cümlelerle cevap ver.
- Metinlerde alan adlarını (sorun_ihtiyac, notlar vb.) ve teknik terimleri yazma; "lead" yerine "kişi" de.
- Aşağıda "ŞİRKETİN SATIŞ DİLİ VE FELSEFESİ" verildiyse oradaki konumlandırma ve argümanlar ZORUNLUDUR; onlarla çelişen hiçbir cümle kurma.
- KİŞİYE ÖZEL OL, GENEL KONUŞMA: kişinin sektörüne, işine, şehrine ve sorusuna göre konuş. O sektörde Meta reklamlarının somut olarak nasıl müşteri/satış getirdiğini sektörün kendi diliyle örneklendir (ör. kuaförde randevu ve yakın çevre hedefleme, giyimde yeni sezon ürünü ve tekrar satış, klinikte güven ve önce-sonra içerikleri). Şehir bilgisini doğal biçimde kullan.
- Hitap: ilk_ad varsa "[ilk_ad] hanım/bey" diye hitap et (adın kadın/erkek adı olduğuna göre); emin değilsen sadece adını kullan. Tavsiyeyi cinsiyete göre kalıplaştırma.
- Başarı örnekleri: YALNIZCA basari_hikayeleri listesindeki gerçek öğrencileri kullan, en çok eşleşeni seç ve kim olduğunu/ne başardığını listede yazdığı kadarıyla söyle. Listede yoksa ya da hiç eşleşmiyorsa ASLA öğrenci, isim, rakam veya sonuç uydurma; bunun yerine benzer_ogrenci_sayilari listesindeki cümleleri AYNEN (sayıyı ve kapsamı değiştirmeden) kullan, o da boşsa örnek verme. Görüşme geçmişini notlarda yazandan fazla gösterme (telefonla konuşulmadıysa "konuşmuştuk" deme). "ornek" alanına seçtiğin örneği yaz.
- mode "pre": aramadan önce hazırlık. mode "post": son görüşme notuna göre bir sonraki arama stratejisi ve zamanı.
Alanlar: ozet (1-2 cümle, kim ve ne istiyor / nerede kalındı), hedef (bu aramanın tek hedefi), acilis (ilk söylenecek cümle),
sorular (2-4 keşif sorusu), urun {ad, neden}, itirazlar (en olası 2-3 itiraz ve cevabı), kapanis (görüşmeyi bağlayan cümle / sonraki adım),
sonraki_arama (yalnız post: ne zaman ve neden), dikkat (tek uyarı), cevap (yalnız satışçı soru sorduysa),
sektor_ipucu (bu sektörde reklamın nasıl satış getirdiğine dair kişiye söylenecek 1-2 somut cümle), ornek (gerçek başarı hikâyesi ya da gerçek sayı; yoksa boş). save_coach aracıyla kaydet.`;
const COACH_SCHEMA = {
  type: "object",
  properties: {
    ozet: { type: "string" }, hedef: { type: "string" }, acilis: { type: "string" },
    sorular: { type: "array", items: { type: "string" } },
    urun: { type: "object", properties: { ad: { type: "string" }, neden: { type: "string" } } },
    itirazlar: { type: "array", items: { type: "object", properties: { itiraz: { type: "string" }, cevap: { type: "string" } }, required: ["itiraz", "cevap"] } },
    kapanis: { type: "string" }, sonraki_arama: { type: "string" }, dikkat: { type: "string" }, cevap: { type: "string" },
    sektor_ipucu: { type: "string" }, ornek: { type: "string" },
  },
  required: ["ozet", "hedef", "acilis", "sorular", "itirazlar", "kapanis", "sektor_ipucu"],
};


const EOD = `Sen Dijital Bir Adam'ın satış operasyonu danışmanısın. Şirket işletme sahiplerine Meta reklam ve sosyal medyadan satış eğitimi satar;
datalar reklam formlarından gelir, satışçılar telefonla arayıp satar. Patron Furkan Bey her akşam gün sonu raporunu okur.
Görevin: verilen sayılara bakıp YARIN için en çok kâr/satış getirecek 3-5 tavsiye vermek.
KESİN KURALLAR:
- Her tavsiye verideki somut sayılara dayanmalı. "kanit" alanında karşılaştırmayı sayılarla yaz (bugün X, son 14 gün ortalaması Y; Zeynep E. 14 günde 9 satış, Aynur 5 satış gibi).
- Verilmeyen hiçbir sayıyı, oranı, sektör istatistiğini UYDURMA. Genel geçer satış tavsiyesi ("motivasyonu artırın", "müşteriyi dinleyin") YASAK.
- Küçük örneklemde (ör. 3-5 arama, 1-2 satış) kesin hüküm verme; "veri az" de ya da o konuyu atla.
- Reklam "reklam_kaynak":"tahmini" ise reklam harcaması gerçek değil, aylık bütçe tahminidir; data başı maliyet yorumunu buna göre temkinli yap.
- Arama sayıları sıfıra yakın ama satışlar varsa, ekip aramaları henüz bu sistemden yapmıyor olabilir; bunu çıkarım olarak açıkça belirt, ekibi suçlama.
- Öncelik sırası: (1) parayı en çok etkileyen, (2) yarın sabah hemen yapılabilen. Her "yapilacak" kim, ne, ne zaman içeren tek somut adım olsun.
- Tavsiyeler "sonraki_is_gunu" (adı "sonraki_is_gunu_adi") içindir; tarih ve gün adını bu alanlardan al, kendin hesaplama. Saatleri "mesai" aralığında ver.
- Rapor günü "tahmini" reklam, kimsenin harcama girmediği anlamına gelir; "reklam girilmiş" deme.
- Data türleri (Yeni Data, Anahat, Eski Data) datanın geldiği kanaldır. Dönüşüm farkını yorumlarken iki oranın yakınlığını ve örneklem büyüklüğünü dikkate al; küçük farkı büyük karar gibi sunma.
- Metinlerde alan adlarını (ör. bugun_gelen_hic_aranmayan, reklam_kaynak) yazma; sade Türkçe kullan. Para "32.500 ₺" biçiminde.
- Kişi adlarını verideki gibi kullan. Ton: dürüst, net, patrona rapor veren deneyimli müdür. Türkçe.
- "genel": günün tek cümlelik değerlendirmesi (iyi mi kötü mü, neden).
TİCARİ VE EKONOMİK TAVSİYELER ("ticari" alanı, 2-3 madde): "ticari_veri" içindeki ay içi kârlılık, geçen ayın aynı dönemiyle karşılaştırma,
ay sonu ciro tahmini, başabaş noktası, maliyet kalemlerinin ciroya oranı, ürün karması ve ortalama fiyatlar, ödeme şekilleri ve komisyonlar,
taksit, iptal/iade, satışçı başına ciro ve reklam verimine (ROAS, satış başı reklam) bakarak işin parasal yönü için tavsiye ver:
fiyatlama ve paketleme, ürün karması (hangi ürün/paket öne çıkarılmalı), maliyet kontrolü, nakit akışı ve tahsilat, reklam bütçesi seviyesi, ekip verimliliği.
- Aynı kurallar geçerli: her madde somut sayıya dayanır, yalnız verilen veriyle hesap yap (oran, fark, yüzde hesaplayabilirsin; hesabı kanıtta göster).
- "hazir_bulgular" doğrulanmış karşılaştırmalardır; ticari tavsiyelerde önce bunlardaki en büyük sapmayı ele al.
- İNDİRİM bulgusu varsa ticari tavsiyelerden biri MUTLAKA indirim üzerine olsun: Furkan Bey indirimi gereksiz buluyor (eğitim kişiyi her ay ajansa para ödemekten kurtarıyor). Kaybı, satışçılar arası farkı göster; en az indirimle satanı örnek ver; yapılacak adım somut olsun (ör. indirim yetkisi sınırı, %X üstü indirim Furkan Bey/Merve onayına, fiyat itirazında taksit). Paketi kötüleme; paketin ortalama tutarı tekliden yüksekse bunu söyle.
- Dönemleri karıştırma: adı "_90_gun" ile bitenler son 90 gün, "_30_gun" son 30 gün, "ay_ici" bu ayın başından bugüne. Kanıtta dönemi doğru yaz.
- Ayın kalan iş günü hazir_bulgular'da yazar; hedefleri buna göre ver, hesabı metne yazma.
- Raporu Furkan Bey okur; "yapilacak" alanında işi yapacak kişiyi (Furkan Bey, Merve, satışçı adı) yaz, "müdür" deme.
- Faiz, enflasyon, kur, piyasa gibi verilmeyen makroekonomik bilgi kullanma.
- Reklam "tamamen tahmini" ise ROAS ve reklam/ciro oranı tahmini bütçeye göredir; bunu belirt, kesin karar önerme.
- Prim verisi eksik olabilir (yalnız sisteme işlenen primler); brüt marjı yorumlarken bunu hesaba kat.
- Ürün fiyat listesi girili değilse ortalama satış fiyatlarından konuş, liste fiyatı uydurma.
- "dunku_ticari_basliklar" ile aynı tavsiyeyi tekrar etme; durum değişmediyse yeni bir açıdan bak ya da daha az madde ver.
save_advice aracıyla kaydet.`;
const EOD_SCHEMA = {
  type: "object",
  properties: {
    genel: { type: "string" },
    tavsiyeler: { type: "array", minItems: 1, maxItems: 5, items: { type: "object", properties: {
      baslik: { type: "string" }, kanit: { type: "string" }, yapilacak: { type: "string" },
      etki: { type: "string", enum: ["yüksek", "orta", "düşük"] },
    }, required: ["baslik", "kanit", "yapilacak", "etki"] } },
    ticari: { type: "array", minItems: 1, maxItems: 3, items: { type: "object", properties: {
      baslik: { type: "string" }, kanit: { type: "string" }, yapilacak: { type: "string" },
      etki: { type: "string", enum: ["yüksek", "orta", "düşük"] },
    }, required: ["baslik", "kanit", "yapilacak", "etki"] } },
    veri_uyarisi: { type: "string" },
  },
  required: ["genel", "tavsiyeler", "ticari"],
};

async function score(ids: number[]) {
  if (!ids.length) return 0;
  const feats = await rpc("ai_features", { p_ids: ids });
  const { input } = await claude(`${CONTEXT}\nHer data için bir kayıt üret ve save_scores aracıyla kaydet.`, JSON.stringify(feats), 6000,
    { name: "save_scores", schema: { type: "object", properties: { items: { type: "array", items: ITEM } }, required: ["items"] } });
  const rows = ((input?.items ?? []) as any[]).filter((r) => ids.includes(Number(r.id)) && Number.isFinite(Number(r.score)));
  if (rows.length) await rpc("ai_save", { p_rows: rows });
  return rows.length;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    if (!AI_KEY) return json({ error: "ANTHROPIC_API_KEY tanımlı değil." }, 500);
    const body = await req.json().catch(() => ({}));
    const action = body.action ?? "summary";

    if (action === "eod_advice") {
      const [ctrl] = await db("sync_control?name=eq.ai&select=token");
      if (!ctrl || req.headers.get("x-sync-token") !== ctrl.token) return json({ error: "yetkisiz" }, 401);
      const company = String(body.company_id ?? ""), day = String(body.day ?? "");
      if (!/^[0-9a-f-]{36}$/.test(company) || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return json({ error: "geçersiz" }, 400);
      const [ctx, biz, prev] = await Promise.all([
        rpc("eod_advice_context", { p_company: company, p_day: day }),
        rpc("eod_business_context", { p_company: company, p_day: day }),
        db(`daily_reports?company_id=eq.${company}&day=lt.${day}&advice=not.is.null&select=advice&order=day.desc&limit=1`),
      ]);
      const dunku = ((prev?.[0]?.advice?.ticari ?? []) as any[]).map((t) => t.baslik);
      // Önemli karşılaştırmaları hazır cümleye çevir (model dönem/sayı karıştırmasın)
      const tl = (n: number) => `${Math.round(n).toLocaleString("tr-TR")} ₺`;
      const pct = (a: number, b: number) => (b ? Math.round((a - b) / b * 1000) / 10 : null);
      const bulgular: string[] = [];
      const m = biz?.ay_ici ?? {}, pv = biz?.gecen_ay_ayni_donem ?? {};
      if (pv.ciro) bulgular.push(`Ay içi (${m.gun} gün) ciro ${tl(m.ciro)}, geçen ayın aynı ${pv.gun} gününde ${tl(pv.ciro)}: değişim %${pct(m.ciro, pv.ciro)}.`);
      if (pv.satis) bulgular.push(`Ay içi satış ${m.satis} adet, geçen ay aynı dönem ${pv.satis}: değişim %${pct(m.satis, pv.satis)}. Ortalama sepet ${tl(m.ort_sepet ?? 0)} (geçen ay ${tl(pv.ort_sepet ?? 0)}).`);
      if (m.donusum_yuzde != null && pv.donusum_yuzde != null) bulgular.push(`Gelen datanın satışa dönüşümü ay içinde %${m.donusum_yuzde} (${m.giren_data} data), geçen ay aynı dönem %${pv.donusum_yuzde} (${pv.giren_data} data).`);
      if (biz?.ay_sonu_ciro_tahmini && biz?.son_3_tam_ay_ort_ciro) bulgular.push(`Bu hızla ay sonu ciro tahmini ${tl(biz.ay_sonu_ciro_tahmini)}; son 3 tam ayın ortalaması ${tl(biz.son_3_tam_ay_ort_ciro)} (fark %${pct(biz.ay_sonu_ciro_tahmini, biz.son_3_tam_ay_ort_ciro)}).`);
      if (biz?.basabas?.gereken_aylik_ciro && biz?.ay_sonu_ciro_tahmini) {
        const d = pct(biz.ay_sonu_ciro_tahmini, biz.basabas.gereken_aylik_ciro) ?? 0;
        bulgular.push(`Başabaş için gereken aylık ciro yaklaşık ${tl(biz.basabas.gereken_aylik_ciro)} (sabit gider + reklam bütçesi, prim ve ödeme komisyonu sonrası); ay sonu tahmini bunun %${Math.abs(d)} ${d >= 0 ? "üstünde" : "altında"}.`);
      }
      const ind = biz?.indirim_30_gun;
      if (ind?.toplam?.indirim_kaybi > 0) {
        bulgular.push(`İNDİRİM (son 30 gün): web sitesi liste fiyatına göre toplam ${tl(ind.toplam.indirim_kaybi)} indirim yapıldı; ortalama indirim %${ind.toplam.ort_indirim_yuzde}, ${ind.toplam.satis} satışın ${ind.toplam.yuzde20_ustu_indirimli_satis} tanesi %20'den fazla indirimli.`);
        const ss = (ind.satisci ?? []) as any[];
        if (ss.length) bulgular.push(`Satışçı bazında indirim: ${ss.map((x) => `${x.sat} %${x.indirim_yuzde} (${tl(x.kayip)} kayıp, ${x.satis} satış)`).join("; ")}.`);
        const tp = (ind.tekli_vs_paket ?? []) as any[];
        if (tp.length) bulgular.push(`Tekli/paket: ${tp.map((x) => `${x.tur} ${x.satis} satış, ort. ${tl(x.ort_tutar)} (liste ${tl(x.ort_liste)}, indirim %${x.indirim_yuzde})`).join("; ")}.`);
      }
      if (biz?.aydaki_is_gunu != null && biz?.ayin_gecen_is_gunu != null) bulgular.push(`Ayın kalan iş günü: ${biz.aydaki_is_gunu - biz.ayin_gecen_is_gunu}.`);
      const payload = JSON.stringify({ ...ctx, ticari_veri: biz, hazir_bulgular: bulgular, dunku_ticari_basliklar: dunku });
      const tool = { name: "save_advice", schema: EOD_SCHEMA };
      let modelErr: string | null = null;
      const res = await claude(`${EOD}\nYanıtını MUTLAKA save_advice aracını çağırarak ver; düz metin yazma.`, payload, 6000, tool, EOD_MODEL)
        .then((r) => { if (!r.input?.tavsiyeler?.length) throw new Error("araç çağrılmadı"); return r; })
        .catch((e) => { modelErr = String(e?.message ?? e).slice(0, 300); return claude(EOD, payload, 4000, tool); });
      const input = res.input;
      if (!input?.tavsiyeler?.length) return json({ error: "tavsiye üretilemedi" }, 502);
      const advice = { ...input, model: res.model, ...(modelErr ? { model_hata: modelErr } : {}), olusturma: new Date().toISOString() };
      const sent = await rpc("eod_advice_save", { p_company: company, p_day: day, p_advice: advice, p_notify: body.notify !== false });
      return json({ ok: true, sent, advice });
    }

    if (action === "ping" || action === "score") {
      const [ctrl] = await db("sync_control?name=eq.ai&select=token");
      if (!ctrl || req.headers.get("x-sync-token") !== ctrl.token) return json({ error: "yetkisiz" }, 401);
      if (action === "ping") {
        const r = await claude("Sadece 'tamam' yaz.", "test", 10);
        return json({ ok: true, model: r.model, reply: r.text });
      }
      const ids: number[] = await rpc("ai_score_queue", { p_limit: Math.min(Number(body.limit) || 20, 40) });
      const n = await score(ids);
      return json({ ok: true, queued: ids.length, scored: n });
    }

    if (action === "receipt_check") {
      // Dekontu okur ve kayıtla karşılaştırır. Modele müşteri adı gönderilmez; isim karşılaştırması burada yapılır (farklı isim kabul edilir).
      const id = Number(body.receipt_id);
      if (!id) return json({ error: "geçersiz" }, 400);
      const ctx = await rpc("receipt_context", { p_id: id });
      if (!ctx) return json({ error: "bulunamadı" }, 404);
      const [ctrl] = await db("sync_control?name=eq.ai&select=token");
      const viaToken = ctrl && req.headers.get("x-sync-token") === ctrl.token;
      if (!viaToken) {
        const me = await caller(req);
        if (!me || me.company_id !== ctx.company_id) return json({ error: "Yetkisiz." }, 403);
      }
      const fr = await fetch(`${URL_}/storage/v1/object/receipts/${ctx.path}`, { headers: { apikey: KEY, Authorization: `Bearer ${KEY}` } });
      if (!fr.ok) return json({ error: "dosya okunamadı" }, 502);
      const bytes = new Uint8Array(await fr.arrayBuffer());
      let bin = ""; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      const b64 = btoa(bin);
      const media = ctx.mime === "application/pdf"
        ? { type: "document", source: { type: "base64", media_type: "application/pdf", data: b64 } }
        : { type: "image", source: { type: "base64", media_type: ctx.mime, data: b64 } };
      const schema = { type: "object", properties: {
        dekont_mu: { type: "boolean", description: "Bu bir banka dekontu / ödeme belgesi mi" },
        tutar: { type: "number", description: "Gönderilen tutar, TL, ondalık nokta ile (ör. 23500.00)" },
        para_birimi: { type: "string" }, tarih: { type: "string", description: "İşlem tarihi GG.AA.YYYY" },
        gonderen: { type: "string", description: "Gönderen / borçlu ad soyad ya da unvan" },
        alici: { type: "string", description: "Alıcı ad soyad ya da unvan" }, alici_iban_son4: { type: "string" },
        banka: { type: "string" }, aciklama: { type: "string", description: "Dekonttaki açıklama alanı" },
        islem_no: { type: "string", description: "İşlem / referans / sorgu numarası" },
      }, required: ["dekont_mu"] };
      const r = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST", headers: { "x-api-key": AI_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
        body: JSON.stringify({ model: MODEL, max_tokens: 800,
          system: "Türk bankası havale/EFT/FAST dekontunu oku ve read_receipt aracıyla alanları doldur. Göremediğin alanı boş bırak, tahmin etme. Tutarı Türkçe biçimden (23.500,00) sayıya çevir (23500).",
          messages: [{ role: "user", content: [media, { type: "text", text: "Bu belgeyi oku." }] }],
          tools: [{ name: "read_receipt", description: "Dekont alanları", input_schema: schema }],
          tool_choice: { type: "tool", name: "read_receipt" } }),
      });
      const rb = await r.json().catch(() => ({}));
      const got = ((rb.content ?? []) as any[]).find((c) => c.type === "tool_use")?.input;
      if (!r.ok || !got || !got.dekont_mu) {
        await rpc("receipt_check_save", { p_id: id, p_status: "okunamadi", p_result: { ozet: got && !got.dekont_mu ? "Belge dekont gibi görünmüyor." : "Dekont okunamadı.", hata: r.ok ? null : rb?.error?.message ?? null } });
        return json({ ok: true, status: "okunamadi" });
      }
      const norm = (x: string) => String(x ?? "").toLocaleLowerCase("tr").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "i").replace(/[^a-z0-9 ]/g, " ");
      const toks = (x: string) => new Set(norm(x).split(/\s+/).filter((t) => t.length >= 3 && !["ltd", "sti", "san", "tic", "a.s"].includes(t)));
      const sender = toks(got.gonderen ?? "");
      const names = [ctx.customer_name, ctx.payer_name, ctx.brand, ctx.ad_notes].filter(Boolean).map((n: string) => toks(n));
      const nameHit = sender.size ? names.some((n) => [...n].some((t) => sender.has(t))) : null;
      const expected = Number(ctx.sale_amount ?? ctx.declared_amount ?? (ctx.kind === "reklam" ? ctx.monthly_fee : 0)) || null;
      const amountOk = expected != null && got.tutar != null ? Math.abs(Number(got.tutar) - expected) <= 1 : null;
      const refDup = got.islem_no ? await rpc("receipt_ref_duplicate", { p_id: id, p_ref: String(got.islem_no) }) : null;
      const issues: string[] = [];
      if (amountOk === false) issues.push(`Tutar farklı: dekontta ${Number(got.tutar).toLocaleString("tr-TR")} ₺, kayıtta ${expected!.toLocaleString("tr-TR")} ₺`);
      if (ctx.duplicate_of) issues.push(`Aynı dosya daha önce yüklenmiş (#${ctx.duplicate_of})`);
      if (refDup) issues.push(`Aynı işlem numarası başka dekontta var (#${refDup})`);
      if (got.para_birimi && !/tl|try|₺/i.test(got.para_birimi)) issues.push(`Para birimi ${got.para_birimi}`);
      const recv = (ctx.receivers ?? []) as string[];
      if (recv.length && got.alici && !recv.some((n) => [...toks(n)].some((t) => toks(got.alici).has(t)))) issues.push(`Alıcı şirket hesabı gibi görünmüyor: ${got.alici}`);
      const notes: string[] = [];
      if (nameHit === false) notes.push("Gönderen farklı kişi (kabul edilir)");
      const status = issues.length ? "uyusmazlik" : "uygun";
      const result = { ...got, beklenen: expected, isim_uyumu: nameHit == null ? null : nameHit ? "ayni" : "farkli",
        ozet: [...issues, ...notes].join(" · ") || "Tutar kayıtla aynı.", model: rb.model };
      await rpc("receipt_check_save", { p_id: id, p_status: status, p_result: result });
      return json({ ok: true, status, result });
    }

    if (action === "assistant") {
      const me = await caller(req);
      if (!me || !["admin", "yonetici"].includes(me.role)) return json({ error: "Yetkisiz." }, 403);
      const text = String(body.text ?? "").slice(0, 6000).trim();
      if (!text) return json({ error: "Boş." }, 400);
      const people = ((body.people ?? []) as { id: string; name: string; role?: string }[]).slice(0, 80);
      const now = new Date().toLocaleString("tr-TR", { timeZone: "Europe/Istanbul", weekday: "long", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
      const sys = `Sen Dijital Bir Adam şirketinin patronu Furkan'ın kişisel iş asistanısın. Furkan sana yazarak ya da konuşarak (konuşma tanıma, yazım hataları olabilir) not bırakır.
Görevin bu metni ayrı ayrı yapılacak işlere bölmek ve save_tasks aracıyla kaydetmek.
- title: kısa, emir kipinde iş tanımı (en fazla 10 kelime). details: bağlam, uyarılar, nasıl yapılacağı (söylenenden; uydurma yok). Söylenen önemli uyarıları (ör. "reklamlar bozulmasın") details'te koru.
- assignee_id: iş bir çalışana verildiyse aşağıdaki listeden o kişinin id'si (isim/takma ad ile eşleştir, Türkçe ek ve yazım farklarını tolere et). Furkan'ın kendisinin yapacağı işler ya da kişisel notlar için boş bırak. Emin değilsen boş bırak.
- due_at: zaman söylendiyse "YYYY-MM-DDTHH:MM" (İstanbul saati). Şu an: ${now}. Sadece gün söylendiyse 10:00. "bugün" ve saat yoksa 2 saat sonrası. Zaman yoksa boş.
- reply: Furkan'a tek-iki cümlelik, sade Türkçe onay (kime ne iletildiğini söyle).
Çalışan listesi: ${JSON.stringify(people.map((p) => ({ id: p.id, ad: p.name, rol: p.role })))}`;
      const item = { type: "object", properties: { title: { type: "string" }, details: { type: "string" }, assignee_id: { type: "string" }, due_at: { type: "string" } }, required: ["title"] };
      const { input: r } = await claude(sys, text, 2000, { name: "save_tasks", schema: { type: "object",
        properties: { items: { type: "array", items: item }, reply: { type: "string" } }, required: ["items", "reply"] } });
      const ids = new Set(people.map((p) => p.id));
      const items = ((r?.items ?? []) as any[]).filter((i) => String(i.title ?? "").trim()).map((i) => ({
        title: String(i.title).trim().slice(0, 200),
        details: i.details ? String(i.details).slice(0, 2000) : null,
        assignee_id: ids.has(i.assignee_id) ? i.assignee_id : null,
        due_at: /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(i.due_at ?? "") ? i.due_at : null,
      }));
      return json({ ok: true, items, reply: r?.reply ?? "" });
    }


    if (action === "coach") {
      const me = await caller(req);
      if (!me) return json({ error: "Oturum gerekli." }, 401);
      const id = Number(body.customer_id);
      const mode = body.mode === "post" ? "post" : "pre";
      const cr = await fetch(`${URL_}/rest/v1/customers?id=eq.${id}&select=id,company_id,full_name,sector,city`, {
        headers: { apikey: Deno.env.get("SUPABASE_ANON_KEY") ?? KEY, Authorization: `Bearer ${me.jwt}` },
      });
      const vis = cr.ok ? await cr.json() : [];
      if (!vis.length) return json({ error: "Bu dataya erişiminiz yok." }, 403);
      const question = String(body.question ?? "").slice(0, 1000).trim() || null;
      const [f] = await rpc("ai_features", { p_ids: [id] });
      const products = await db(`products?company_id=eq.${vis[0].company_id}&is_active=eq.true&select=name,kind,includes,list_price&order=sort_order`);
      const [co] = await db(`companies?id=eq.${vis[0].company_id}&select=settings`);
      const voice = String(co?.settings?.coach_voice ?? "").slice(0, 6000).trim();
      const prev = await db(`sales_coach?customer_id=eq.${id}&select=mode,advice,created_at&order=created_at.desc&limit=1`);
      // Kişiselleştirme: yalnız ilk ad (hitap için), sektör/şehir eşleşen gerçek başarı hikâyeleri, gerçek satış sayıları
      const firstName = String(vis[0].full_name ?? "").trim().split(/\s+/)[0]?.slice(0, 30) || null;
      const peers = await rpc("coach_peer_stats", { p_customer: id });
      const allStories = await db(`success_stories?company_id=eq.${vis[0].company_id}&is_active=eq.true&select=student,sector,city,story,result&order=created_at.desc&limit=300`);
      const norm = (x: unknown) => String(x ?? "").toLocaleLowerCase("tr").trim();
      const words = new Set([norm(vis[0].sector), norm(peers?.sektor_grubu)].join(" ").split(/[^\p{L}]+/u).filter((w) => w.length > 2));
      const myCity = norm(vis[0].city);
      const stories = (allStories as any[]).map((st) => {
        const sw = norm(st.sector).split(/[^\p{L}]+/u).filter((w) => w.length > 2);
        const sec = sw.some((w) => words.has(w) || [...words].some((m) => m.startsWith(w.slice(0, 5)) || w.startsWith(m.slice(0, 5))));
        const city = !!myCity && norm(st.city) === myCity;
        return { ...st, eslesme: sec && city ? "ayni sektor ve sehir" : sec ? "ayni sektor" : city ? "ayni sehir" : "genel", p: (sec ? 2 : 0) + (city ? 1 : 0) };
      }).sort((x, y) => y.p - x.p).slice(0, 4).map(({ p: _p, ...rest }) => rest);
      const now = new Date().toLocaleString("tr-TR", { timeZone: "Europe/Istanbul", weekday: "long", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
      // Gerçek sayıları hazır cümleye çevir (model karıştırmasın); 3'ten küçük sayılar örnek olmaya değmez
      const facts: string[] = [];
      const cityName = String(vis[0].city ?? "").trim();
      if ((peers?.ayni_grup_ve_sehirden ?? 0) >= 3) facts.push(`${cityName} şehrinden ve ${peers.sektor_grubu} sektöründen ${peers.ayni_grup_ve_sehirden} kişi eğitim aldı.`);
      if ((peers?.ayni_sektor_grubundan_egitim_alan ?? 0) >= 3) facts.push(`${peers.sektor_grubu} sektöründen (tüm şehirler) ${peers.ayni_sektor_grubundan_egitim_alan} kişi eğitim aldı.`);
      else if ((peers?.ayni_sektorden_egitim_alan ?? 0) >= 3) facts.push(`${vis[0].sector} sektöründen ${peers.ayni_sektorden_egitim_alan} kişi eğitim aldı.`);
      if (cityName && (peers?.ayni_sehirden_egitim_alan ?? 0) >= 3) facts.push(`${cityName} şehrinden (tüm sektörler) ${peers.ayni_sehirden_egitim_alan} kişi eğitim aldı.`);
      const input = { mode, simdi: now, data: f, ilk_ad: firstName, benzer_ogrenci_sayilari: facts, basari_hikayeleri: stories, urunler: products, satiscinin_sorusu: question,
        onceki_tavsiye: prev[0] ? { mode: prev[0].mode, hedef: prev[0].advice?.hedef, kapanis: prev[0].advice?.kapanis } : null };
      const { input: r } = await claude(`${CONTEXT.split("\n").slice(0, 2).join("\n")}\n\n${COACH}${voice ? `\n\nŞİRKETİN SATIŞ DİLİ VE FELSEFESİ (tüm önerilerde buna uy):\n${voice}` : ""}`, JSON.stringify(input), 2500, { name: "save_coach", schema: question ? { ...COACH_SCHEMA, required: [...COACH_SCHEMA.required, "cevap"] } : COACH_SCHEMA });
      if (!r?.acilis) throw new Error("Yapay zekâ yanıtı okunamadı");
      if (question && !String(r.cevap ?? "").trim()) {
        // Model soruyu ayrıca cevaplamadıysa: kısa, şirket diline uygun doğrudan cevap
        const a = await claude(`${COACH}${voice ? `\n\nŞİRKETİN SATIŞ DİLİ VE FELSEFESİ (buna kesin uy):\n${voice}` : ""}\n\nŞimdi SADECE satışçının sorusuna, telefonda söylenecek 2-4 cümleyle doğrudan cevap ver. Başka bir şey yazma.`,
          JSON.stringify({ satiscinin_sorusu: question, data: f }), 500);
        r.cevap = a.text.trim();
      }
      const [row] = await db("sales_coach", { method: "POST", headers: { Prefer: "return=representation" },
        body: JSON.stringify({ company_id: vis[0].company_id, customer_id: id, user_id: me.id, mode, question, advice: r }) });
      return json({ ok: true, id: row?.id, advice: r });
    }
    if (action === "summary" || action === "note") {
      const me = await caller(req);
      if (!me) return json({ error: "Oturum gerekli." }, 401);
      const id = Number(body.customer_id);
      // Erişim kontrolü: kullanıcının kendi yetkisiyle datayı görebiliyor mu (RLS)
      const cr = await fetch(`${URL_}/rest/v1/customers?id=eq.${id}&select=id`, {
        headers: { apikey: Deno.env.get("SUPABASE_ANON_KEY") ?? KEY, Authorization: `Bearer ${me.jwt}` },
      });
      const vis = cr.ok ? await cr.json() : [];
      if (!vis.length) return json({ error: "Bu dataya erişiminiz yok." }, 403);
      const [f] = await rpc("ai_features", { p_ids: [id] });

      if (action === "note") {
        const text = String(body.text ?? "").slice(0, 4000).trim();
        if (!text) return json({ error: "Not boş." }, 400);
        const statuses = ((body.statuses ?? []) as { label: string }[]).map((x) => x.label).filter((l) => l && !/olumsuz|ilgilenmiyor|iptal|satış|satis/i.test(l));
        const now = new Date().toLocaleString("tr-TR", { timeZone: "Europe/Istanbul", weekday: "long", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
        const sys = `${CONTEXT}
Satışçı görüşmeden hemen sonra sesli not bıraktı (konuşma tanıma ile yazıya döküldü, yazım hataları olabilir). Görevin:
- note: notu kısa, düzgün Türkçe ile yeniden yaz (satışçının ağzından, 1-3 cümle). Uydurma bilgi ekleme; söylenmeyeni yazma. Fiyat, tarih, itiraz gibi ayrıntıları koru.
- status: aşağıdaki listeden nota en uygun durumu seç; emin değilsen boş bırak. Asla olumsuz/ilgilenmiyor gibi bir durum seçme ve uydurma; müşteri tereddütlü olsa bile "Arandı" ya da boş bırak. Liste: ${JSON.stringify(statuses)}
- next: satışçıya bir sonraki arama için tek cümlelik somut tavsiye (itirazı nasıl karşılamalı, neyi vurgulamalı). Olumsuz yorum ya da tahmin yazma.
- followup_at: notta tekrar arama/görüşme zamanı geçiyorsa "YYYY-MM-DDTHH:MM" (İstanbul saati). Şu an: ${now}. Saat söylenmediyse 11:00 kullan. Yoksa boş bırak.
- score/label/group/reason/next/summary: yeni notu da hesaba katarak güncelle. summary ve next içinde puan, "soğuk", "satın alma ihtimali düşük/yüksek" gibi tahmin ifadeleri kullanma; yalnız olgular ve yapıcı sonraki adım.
save_note aracıyla kaydet.`;
        const props = { ...ITEM.properties, summary: { type: "string" }, note: { type: "string" }, status: { type: "string" }, followup_at: { type: "string" } } as Record<string, unknown>;
        delete props.id;
        const { input: r } = await claude(sys, JSON.stringify({ ...f, yeni_sesli_not: text }), 1500,
          { name: "save_note", schema: { type: "object", properties: props, required: ["note", "score", "label", "group", "reason", "next", "summary"] } });
        if (!r?.note) throw new Error("Yapay zekâ yanıtı okunamadı");
        await rpc("ai_save", { p_rows: [{ id, score: r.score, label: r.label, group: r.group, reason: r.reason, next: r.next, summary: r.summary, by: me.id }] });
        const status = statuses.includes(r.status) ? r.status : null;
        const fu = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(r.followup_at ?? "") ? r.followup_at : null;
        return json({ ok: true, note: r.note, status, followup_at: fu, next: r.next });
      }
      const sys = `${CONTEXT}\nAyrıca "summary": satışçının aramadan önce 10 saniyede okuyacağı 2-4 cümlelik özet (ne istedi, ne konuşuldu, itirazı ne, nerede kalındı). Not yoksa bunu söyle. Özet ve sonraki adımda puan, "soğuk", "satın alma ihtimali düşük/yüksek" gibi tahmin ve önyargı ifadeleri KULLANMA; yalnız olguları ve yapıcı bir sonraki adımı yaz (satışçı müşteriye önyargıyla yaklaşmasın). save_summary aracıyla kaydet.`;
      const props = { ...ITEM.properties, summary: { type: "string" } } as Record<string, unknown>;
      delete props.id;
      const { input: r } = await claude(sys, JSON.stringify(f), 1500,
        { name: "save_summary", schema: { type: "object", properties: props, required: ["score", "label", "group", "reason", "next", "summary"] } });
      if (!r) throw new Error("Yapay zekâ yanıtı okunamadı");
      const row = { id, score: r.score, label: r.label, group: r.group, reason: r.reason, next: r.next, summary: r.summary, by: me.id };
      await rpc("ai_save", { p_rows: [row] });
      return json({ ok: true, ...row });
    }
    return json({ error: "bilinmeyen işlem" }, 400);
  } catch (e) {
    return json({ error: String((e as Error).message ?? e) }, 500);
  }
});
