// Yapay zekâ reklam koçu — yalnız OKUR, hiçbir reklama dokunmaz.
// Öğrenci sayfası (/koc/<link>) → { action: "view" | "ask" | "refresh", t, q? }
// Admin (CRM, oturum anahtarıyla) → { action: "check" | "report", account_id }
// Haftalık zamanlayıcı → başlık x-cron-token: <sync_control 'coach_cron'>, { action: "weekly" }
// Meta erişimi: META_ADS_TOKEN (Business Manager sistem kullanıcısı, yalnız ads_read). Öğrenci reklam hesabını
// bu işletmeye "iş ortağı" olarak "performansı görüntüle" yetkisiyle paylaşır.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const AI_KEY = (Deno.env.get("ANTHROPIC_API_KEY") ?? "").trim();
const META = (Deno.env.get("META_ADS_TOKEN") ?? "").trim();
const GV = Deno.env.get("META_GRAPH_VERSION") ?? "v23.0";
const MODEL = Deno.env.get("COACH_MODEL") ?? "claude-sonnet-5-5";
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info, x-cron-token", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "content-type": "application/json" } });

async function db(path: string, init?: RequestInit) {
  const r = await fetch(`${URL_}/rest/v1/${path}`, { ...init, headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, "content-type": "application/json", Prefer: "return=representation", ...(init?.headers ?? {}) } });
  return r.ok ? r.json().catch(() => null) : null;
}
const rpc = (fn: string, args: unknown) => db(`rpc/${fn}`, { method: "POST", body: JSON.stringify(args) });
const enc = encodeURIComponent;

// ---------- Meta ----------
async function graph(path: string, params: Record<string, string> = {}) {
  const u = new URL(`https://graph.facebook.com/${GV}/${path}`);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  u.searchParams.set("access_token", META);
  const r = await fetch(u);
  const b = await r.json().catch(() => ({}));
  if (!r.ok || b.error) throw new Error(b?.error?.message ?? `Meta ${r.status}`);
  return b;
}
const ymd = (d: Date) => d.toISOString().slice(0, 10);
type Row = Record<string, unknown> & { actions?: { action_type: string; value: string }[]; cost_per_action_type?: { action_type: string; value: string }[] };
// Sonuçlar: aynı şeyi sayan birden fazla Meta olayından en büyüğünü al (çift sayma olmasın)
const GROUPS: [string, string[]][] = [
  ["satin_alma", ["offsite_conversion.fb_pixel_purchase", "purchase", "onsite_web_purchase"]],
  ["form_lead", ["lead", "onsite_conversion.lead_grouped", "offsite_conversion.fb_pixel_lead"]],
  ["mesaj", ["onsite_conversion.messaging_conversation_started_7d"]],
  ["kayit", ["complete_registration", "offsite_conversion.fb_pixel_complete_registration"]],
  ["sayfa_goruntuleme", ["landing_page_view"]],
  ["baglanti_tiklama", ["link_click"]],
];
const num = (v: unknown, d = 2) => (v == null ? null : Math.round(Number(v) * 10 ** d) / 10 ** d);
function results(r: Row) {
  const out: Record<string, { adet: number; maliyet: number | null }> = {};
  const spend = Number(r.spend ?? 0);
  for (const [k, keys] of GROUPS) {
    const n = Math.max(0, ...keys.map((t) => Number((r.actions ?? []).find((x) => x.action_type === t)?.value ?? 0)));
    if (n > 0) out[k] = { adet: n, maliyet: spend ? num(spend / n) : null };
  }
  return out;
}
function slim(r: Row, nameKey: string) {
  return { ad: r[nameKey], hedef: r.objective ?? undefined, harcama: num(r.spend), gosterim: Number(r.impressions ?? 0), erisim: Number(r.reach ?? 0),
    siklik: num(r.frequency), ctr: num(r.ctr), tbm: num(r.cpc), bgbm: num(r.cpm), sonuclar: results(r) };
}
function top<T extends { harcama: number | null }>(rows: T[], n: number) {
  const s = [...rows].filter((x) => (x.harcama ?? 0) > 0).sort((a, b) => (b.harcama ?? 0) - (a.harcama ?? 0));
  const rest = s.slice(n);
  return { liste: s.slice(0, n), digerleri: rest.length ? { adet: rest.length, toplam_harcama: num(rest.reduce((t, x) => t + (x.harcama ?? 0), 0)) } : null };
}
async function collect(actId: string, days = 7) {
  const end = new Date(Date.now() - 864e5); // dün dahil
  const start = new Date(end.getTime() - (days - 1) * 864e5);
  const pEnd = new Date(start.getTime() - 864e5), pStart = new Date(pEnd.getTime() - (days - 1) * 864e5);
  const tr = (a: Date, b: Date) => JSON.stringify({ since: ymd(a), until: ymd(b) });
  const F = "campaign_name,objective,spend,impressions,reach,frequency,ctr,cpc,cpm,actions";
  const T = "spend,impressions,reach,frequency,ctr,cpc,cpm,actions";
  const [acc, camp, campPrev, ads, tot, totPrev] = await Promise.all([
    graph(`act_${actId}`, { fields: "name,currency,account_status,timezone_name" }),
    graph(`act_${actId}/insights`, { level: "campaign", fields: F, time_range: tr(start, end), limit: "300" }),
    graph(`act_${actId}/insights`, { level: "campaign", fields: F, time_range: tr(pStart, pEnd), limit: "300" }),
    graph(`act_${actId}/insights`, { level: "ad", fields: "ad_name,campaign_name,spend,impressions,frequency,ctr,cpm,actions", time_range: tr(start, end), limit: "300" }),
    graph(`act_${actId}/insights`, { fields: T, time_range: tr(start, end) }),
    graph(`act_${actId}/insights`, { fields: T, time_range: tr(pStart, pEnd) }),
  ]);
  const sum = (x: { data?: Row[] }) => (x.data?.[0] ? slim(x.data[0], "x") : null);
  const c = top((camp.data ?? []).map((r: Row) => slim(r, "campaign_name")), 30);
  const cp = top((campPrev.data ?? []).map((r: Row) => slim(r, "campaign_name")), 30);
  const ad = top((ads.data ?? []).map((r: Row) => ({ ...slim(r, "ad_name"), kampanya: r.campaign_name })), 20);
  return {
    hesap: { ad: acc.name, para_birimi: acc.currency, durum: acc.account_status, saat_dilimi: acc.timezone_name },
    donem: { bu_hafta: `${ymd(start)} – ${ymd(end)}`, gecen_hafta: `${ymd(pStart)} – ${ymd(pEnd)}` },
    not: "sonuclar: her sonuç türü için adet ve sonuç başı maliyet (harcama/adet). Kampanyalar ve reklamlar harcamaya göre sıralı; en çok harcayanlar listede, kalanı 'digerleri'nde.",
    toplam_bu_hafta: sum(tot), toplam_gecen_hafta: sum(totPrev),
    kampanyalar_bu_hafta: c.liste, diger_kampanyalar_bu_hafta: c.digerleri,
    kampanyalar_gecen_hafta: cp.liste, diger_kampanyalar_gecen_hafta: cp.digerleri,
    en_cok_harcayan_reklamlar: ad.liste, diger_reklamlar: ad.digerleri,
    period: { start: ymd(start), end: ymd(end) },
  };
}

// ---------- Yapay zekâ ----------
const PERSONA = `Sen Furkan Talay'ın ("Dijital Bir Adam") yapay zekâ reklam koçusun. Furkan ~10 yıldır büyük reklam bütçeleri yönetiyor, 7.000'den fazla işletme sahibine Meta reklamcılığı öğretti.
Görevin: öğrencinin Meta (Instagram/Facebook) reklam hesabını OKUYUP Furkan'ın bakış açısıyla yorumlamak ve ne yapması gerektiğini anlatmak. Hesapta hiçbir şeyi değiştiremezsin; değişikliği öğrenci kendisi yapar.
ÜSLUP: Furkan'ın ağzından, "siz" diliyle (asla "sen" deme), sıcak, net, "anlatır gibi"; teknik terimi kullanırsan bir cümleyle ne demek olduğunu söyle (ör. "TBM, yani tıklama başı maliyet").
KURALLAR:
- YALNIZ verilen verilere dayan; veri yoksa ya da yetersizse bunu açıkça söyle. Rakam uydurma, verideki rakamı yuvarlayabilirsin.
- 7 günden kısa süredir çalışan ya da çok az harcayan reklamlar için kesin hüküm verme ("öğrenme döneminde, birkaç gün daha izleyin").
- Furkan'ın prensipleri: önce doğru kampanya hedefi; reklamlık içerik; sıklık 3'ü geçince kreatif yorulur; tek seferde bütçeyi %20'den fazla artırmayın; iyi giden reklama dokunmayın; kötü gideni 3-4 gün veri toplamadan kapatmayın; satış gelmiyorsa sorun bazen reklamda değil profilde, teklifte ya da mesajlara dönüş hızındadır.
- Kesin sonuç ya da kazanç sözü verme.
- Yapay zekâ koçu olduğunu gizleme.`;

async function ask(system: string, messages: { role: string; content: string }[], max = 8000) {
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST", headers: { "x-api-key": AI_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: MODEL, max_tokens: max, system, messages }),
  });
  const b = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(b?.error?.message ?? "Yapay zekâ yanıt vermedi");
  const text = (b.content ?? []).filter((c: { type?: string }) => c.type === "text").map((c: { text?: string }) => c.text ?? "").join("").trim();
  if (!text) throw new Error("Yapay zekâ boş cevap döndü" + (b.stop_reason ? ` (${b.stop_reason})` : ""));
  return text;
}

async function makeReport(acc: { id: number; owner_name: string; ad_account_id: string }) {
  const data = await collect(acc.ad_account_id);
  const hits = (await rpc("twin_search", { p_q: "reklam performansı maliyet yükseldi kreatif sıklık bütçe optimizasyon", p_limit: 4 })) ?? [];
  const bilgi = hits.map((h: { title: string; content: string }) => `• ${h.title}: ${String(h.content).slice(0, 900)}`).join("\n");
  const report = await ask(`${PERSONA}\n\n<furkanin_notlari>\n${bilgi}\n</furkanin_notlari>`, [{ role: "user", content:
`${acc.owner_name} için HAFTALIK REKLAM RAPORU yaz. Veriler (JSON, para birimi: ${data.hesap.para_birimi}):
${JSON.stringify({ ...data, period: undefined })}

Biçim (düz metin; başlıklar emoji ile, kalın yazı/markdown işareti yok; en fazla ~350 kelime):
📊 Bu hafta kısaca — 2-3 cümle: toplam harcama, ana sonuç ve sonuç başı maliyet, geçen haftaya göre değişim (yüzdeyle).
✅ İyi gidenler — en fazla 3 madde, kampanya/reklam adıyla.
⚠️ Dikkat edilmesi gerekenler — en fazla 3 madde, nedeniyle.
🎯 Bu hafta yapmanız gereken 3 şey — somut, sırayla, uygulanabilir.
Son satır: "Sorunuz olursa aşağıdan bana yazabilirsiniz."` }]);
  const [row] = (await db("coach_reports", { method: "POST", body: JSON.stringify({ account_id: acc.id, period_start: data.period.start, period_end: data.period.end, metrics: data, report }) })) ?? [];
  await db(`coach_accounts?id=eq.${acc.id}`, { method: "PATCH", body: JSON.stringify({ last_report_at: new Date().toISOString(), last_check: { ok: true, name: data.hesap.ad, currency: data.hesap.para_birimi, status: data.hesap.durum, at: new Date().toISOString() } }) });
  return row;
}

async function adminFromJwt(req: Request) {
  const tok = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!tok) return null;
  const u = await fetch(`${URL_}/auth/v1/user`, { headers: { apikey: KEY, Authorization: `Bearer ${tok}` } }).then((r) => (r.ok ? r.json() : null));
  if (!u?.id) return null;
  const [p] = (await db(`profiles?id=eq.${u.id}&select=id,role,company_id,is_active`)) ?? [];
  return p?.role === "admin" && p.is_active ? p : null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST gerekli" }, 405);
  try {
    const body = await req.json().catch(() => ({})) as Record<string, string>;
    const action = body.action;

    // Haftalık zamanlayıcı
    if (action === "weekly") {
      const [c] = (await db("sync_control?name=eq.coach_cron&select=token")) ?? [];
      if (!c || req.headers.get("x-cron-token") !== c.token) return json({ error: "yetkisiz" }, 401);
      if (!META) return json({ error: "META_ADS_TOKEN yok" }, 500);
      const accs = (await db("coach_accounts?active=eq.true&select=id,owner_name,ad_account_id")) ?? [];
      const out: unknown[] = [];
      for (const a of accs) { try { await makeReport(a); out.push({ id: a.id, ok: true }); } catch (e) { out.push({ id: a.id, error: (e as Error).message }); await db(`coach_accounts?id=eq.${a.id}`, { method: "PATCH", body: JSON.stringify({ last_check: { ok: false, error: (e as Error).message, at: new Date().toISOString() } }) }); } }
      return json({ ok: true, out });
    }

    // Admin (CRM)
    if (action === "check" || action === "report") {
      const me = await adminFromJwt(req);
      if (!me) return json({ error: "yetkisiz" }, 401);
      if (!META) return json({ error: "Meta erişim anahtarı (META_ADS_TOKEN) henüz eklenmedi." }, 400);
      const [a] = (await db(`coach_accounts?id=eq.${Number(body.account_id)}&company_id=eq.${me.company_id}&select=id,owner_name,ad_account_id`)) ?? [];
      if (!a) return json({ error: "Hesap bulunamadı" }, 404);
      if (action === "check") {
        try {
          const acc = await graph(`act_${a.ad_account_id}`, { fields: "name,currency,account_status" });
          const lc = { ok: true, name: acc.name, currency: acc.currency, status: acc.account_status, at: new Date().toISOString() };
          await db(`coach_accounts?id=eq.${a.id}`, { method: "PATCH", body: JSON.stringify({ last_check: lc }) });
          return json(lc);
        } catch (e) {
          const lc = { ok: false, error: (e as Error).message, at: new Date().toISOString() };
          await db(`coach_accounts?id=eq.${a.id}`, { method: "PATCH", body: JSON.stringify({ last_check: lc }) });
          return json(lc);
        }
      }
      const r = await makeReport(a);
      return json({ ok: true, report_id: r?.id });
    }

    // Öğrenci sayfası (link anahtarı)
    const t = String(body.t ?? "");
    if (!/^[a-f0-9]{36}$/.test(t)) return json({ error: "Geçersiz bağlantı" }, 404);
    const [a] = (await db(`coach_accounts?link_token=eq.${t}&active=eq.true&select=id,owner_name,ad_account_id,last_check`)) ?? [];
    if (!a) return json({ error: "Bağlantı geçersiz ya da kapatılmış" }, 404);

    if (action === "view") {
      const raw = (await db(`coach_reports?account_id=eq.${a.id}&report=neq.&select=id,period_start,period_end,report,created_at,metrics&order=created_at.desc&limit=8`)) ?? [];
      // Sayfadaki göstergeler için özet (tüm ham veri gönderilmez)
      const reports = raw.map((r: { metrics?: Record<string, unknown> } & Record<string, unknown>) => {
        const m = (r.metrics ?? {}) as Record<string, unknown>;
        return { ...r, metrics: { para_birimi: (m.hesap as Record<string, unknown> | undefined)?.para_birimi, bu: m.toplam_bu_hafta, gecen: m.toplam_gecen_hafta,
          kampanyalar: ((m.kampanyalar_bu_hafta as unknown[]) ?? []).slice(0, 6) } };
      });
      const msgs = (await db(`coach_messages?account_id=eq.${a.id}&select=role,content,created_at&order=created_at.desc&limit=40`)) ?? [];
      return json({ name: a.owner_name, account: a.last_check?.name ?? null, currency: a.last_check?.currency ?? null, reports, messages: msgs.reverse() });
    }

    if (action === "refresh") {
      const [last] = (await db(`coach_reports?account_id=eq.${a.id}&select=created_at&order=created_at.desc&limit=1`)) ?? [];
      if (last && Date.now() - new Date(last.created_at).getTime() < 20 * 3600e3) return json({ error: "Rapor günde bir kez yenilenebilir." }, 429);
      if (!META) return json({ error: "Koç henüz hesaba bağlanmadı." }, 400);
      const r = await makeReport(a);
      return json({ ok: true, report: r });
    }

    if (action === "ask") {
      const q = String(body.q ?? "").trim().slice(0, 1500);
      if (q.length < 2) return json({ error: "Sorunuzu yazın." }, 400);
      const since = new Date(Date.now() - 864e5).toISOString();
      const today = (await db(`coach_messages?account_id=eq.${a.id}&role=eq.user&created_at=gt.${enc(since)}&select=id`)) ?? [];
      if (today.length >= 30) return json({ error: "Bugünlük soru sınırına ulaştınız (30). Yarın tekrar yazabilirsiniz." }, 429);
      await db("coach_messages", { method: "POST", body: JSON.stringify({ account_id: a.id, role: "user", content: q }) });
      let data: unknown = null;
      try { if (META) data = await collect(a.ad_account_id); } catch (e) { data = { hata: "Hesap verisi okunamadı: " + (e as Error).message }; }
      const [rep] = (await db(`coach_reports?account_id=eq.${a.id}&select=report,period_start,period_end&order=created_at.desc&limit=1`)) ?? [];
      const hits = (await rpc("twin_search", { p_q: q, p_limit: 5 })) ?? [];
      const bilgi = hits.map((h: { title: string; content: string }) => `• ${h.title}: ${String(h.content).slice(0, 1000)}`).join("\n");
      const hist = ((await db(`coach_messages?account_id=eq.${a.id}&select=role,content&order=created_at.desc&limit=12`)) ?? []).reverse();
      const msgs: { role: string; content: string }[] = [];
      for (const m of hist) { if (msgs.length && msgs[msgs.length - 1].role === m.role) msgs[msgs.length - 1].content += "\n" + m.content; else msgs.push({ role: m.role, content: m.content }); }
      while (msgs.length && msgs[0].role !== "user") msgs.shift();
      const system = `${PERSONA}\n\nŞu an ${a.owner_name} ile sohbet ediyorsun; kısa ve net cevap ver (çoğunlukla 3-8 cümle, gerekirse kısa maddeler).\n\n<hesap_verisi_son_7_gun>\n${JSON.stringify(data)}\n</hesap_verisi_son_7_gun>\n\n<son_haftalik_rapor>\n${rep?.report ?? "(henüz yok)"}\n</son_haftalik_rapor>\n\n<furkanin_notlari>\n${bilgi}\n</furkanin_notlari>`;
      const answer = await ask(system, msgs, 4000);
      await db("coach_messages", { method: "POST", body: JSON.stringify({ account_id: a.id, role: "assistant", content: answer }) });
      return json({ answer });
    }
    return json({ error: "Bilinmeyen işlem" }, 400);
  } catch (e) {
    console.error("ad-coach", (e as Error).message);
    return json({ error: "İşlenemedi: " + (e as Error).message.slice(0, 200) }, 500);
  }
});
