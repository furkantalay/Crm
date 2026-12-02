// sistemler.io (dijitalbiradam.co) formu → CRM. İş akışındaki Webhook adımı bu adrese POST eder:
//   /functions/v1/form-ingest?token=<sync_control 'webform'>
// Gövde biçimi esnek: sistemler.io'nun gönderdiği kişi alanlarını, özel alanları ve reklam kaynağı bilgisini arar.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const h = { apikey: KEY, Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });

async function db(path: string, init: RequestInit = {}) {
  const r = await fetch(`${URL_}/rest/v1/${path}`, { ...init, headers: { ...h, ...(init.headers ?? {}) } });
  const t = await r.text();
  if (!r.ok) throw new Error(`${path}: ${t}`);
  return t ? JSON.parse(t) : null;
}

// İç içe nesnede anahtar adına göre (büyük/küçük harf, boşluk, alt çizgi, Türkçe karakter farkı gözetmeden) ilk dolu değeri bul
const norm = (k: string) => k.toLocaleLowerCase("tr").replace(/[ıi̇]/g, "i").replace(/ş/g, "s").replace(/ğ/g, "g").replace(/ü/g, "u").replace(/ö/g, "o").replace(/ç/g, "c").replace(/[^a-z0-9]/g, "");
function find(obj: unknown, keys: string[], depth = 0): string | null {
  if (!obj || typeof obj !== "object" || depth > 4) return null;
  const want = keys.map(norm);
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    if (want.includes(norm(k)) && v != null && typeof v !== "object" && String(v).trim()) return String(v).trim();
  }
  for (const v of Object.values(obj as Record<string, unknown>)) {
    if (Array.isArray(v)) {
      // [{ name/label/key, value }] biçimli özel alanlar
      for (const it of v) {
        if (it && typeof it === "object") {
          const o = it as Record<string, unknown>;
          const label = String(o.name ?? o.label ?? o.key ?? o.fieldKey ?? "");
          if (label && want.includes(norm(label)) && o.value != null && String(o.value).trim()) return String(o.value).trim();
          const deep = find(it, keys, depth + 1); if (deep) return deep;
        }
      }
    } else if (v && typeof v === "object") {
      const deep = find(v, keys, depth + 1); if (deep) return deep;
    }
  }
  return null;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "POST gerekli" }, 405);
  try {
    const token = new URL(req.url).searchParams.get("token") ?? req.headers.get("x-sync-token");
    const [ctrl] = await db("sync_control?name=eq.webform&select=token");
    if (!ctrl || token !== ctrl.token) return json({ error: "yetkisiz" }, 401);

    const ct = req.headers.get("content-type") ?? "";
    let body: Record<string, unknown> = {};
    if (ct.includes("application/x-www-form-urlencoded") || ct.includes("multipart/form-data")) {
      const f = await req.formData(); f.forEach((v, k) => { body[k] = String(v); });
    } else {
      body = await req.json().catch(() => ({}));
    }
    const [co] = await db(`companies?slug=eq.${encodeURIComponent(String(body.company ?? "dijitalbiradam"))}&select=id`);
    if (!co) return json({ error: "şirket bulunamadı" }, 404);

    const first = find(body, ["first_name", "firstName", "ad", "isim"]);
    const last = find(body, ["last_name", "lastName", "soyad", "soyadi"]);
    const full = find(body, ["full_name", "fullName", "name", "ad_soyad", "adsoyad", "adiniz soyadiniz", "isim soyisim"]);
    const fbclid = find(body, ["fbclid"]);
    const created = Date.now();
    const lead = {
      name: full ?? ([first, last].filter(Boolean).join(" ") || null),
      phone: find(body, ["phone", "telefon", "phone_number", "telefon numarasi", "telefon numaraniz", "gsm", "cep"]),
      email: find(body, ["email", "e-posta", "eposta", "mail"]),
      city: find(body, ["city", "sehir", "il"]),
      sector: find(body, ["sector", "sektor", "sektorunuz", "sektorunuz nedir", "isletme sektoru", "meslek", "company_name"]),
      note: find(body, ["problem", "sorun", "ihtiyac", "mesaj", "message", "not", "notes", "aciklama", "sorununuz nedir", "reklamlarla ilgili yasadiginiz problem nedir"]),
      training: find(body, ["egitim", "ilgilendiginiz egitim", "training", "kurs"]),
      budget: find(body, ["aylik reklam butceniz ne kadar", "butce", "aylik butce", "reklam butcesi", "budget"]),
      instagram: find(body, ["instagram adresiniz nedir", "instagram", "instagram adresi", "instagram hesabi"]),
      ad: {
        fbclid,
        fbc: find(body, ["fbc", "_fbc"]) ?? (fbclid ? `fb.1.${created}.${fbclid}` : null),
        fbp: find(body, ["fbp", "_fbp"]),
        source: find(body, ["utm_source", "utmSource"]),
        medium: find(body, ["utm_medium", "utmMedium"]),
        campaign: find(body, ["utm_campaign", "utmCampaign", "campaign"]),
        ad_name: find(body, ["utm_content", "utmContent", "ad_name"]),
        adset: find(body, ["utm_term", "utmTerm", "adset_name"]),
        campaign_id: find(body, ["campaign_id", "campaignId"]),
        adset_id: find(body, ["adset_id", "adSetId", "adsetId"]),
        ad_id: find(body, ["ad_id", "adId"]),
        landing_page: find(body, ["landing_page", "url", "page_url", "pageUrl"]),
      },
    };

    const res = await db("rpc/web_form_ingest", { method: "POST", body: JSON.stringify({ p_company: co.id, p_lead: lead }) });
    await db("web_form_raw", { method: "POST", body: JSON.stringify({ company_id: co.id, payload: body, customer_id: res?.customer_id ?? null, result: res?.result ?? null }) });
    return json({ ok: true, result: res?.result });
  } catch (e) {
    console.error("form-ingest", (e as Error).message);
    return json({ error: "işlenemedi" }, 500);
  }
});
