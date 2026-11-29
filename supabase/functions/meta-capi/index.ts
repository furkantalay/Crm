// Meta Conversions API gönderici (cron, 5 dk; x-sync-token = sync_control 'capi').
// capi_events kuyruğundaki Purchase / QualifiedLead olaylarını, kişisel verileri SHA-256 ile özetleyerek gönderir.
// Erişim anahtarı yalnız Supabase sırrı META_CAPI_TOKEN'da durur. Anahtar yoksa hiçbir şey göndermez.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const TOKEN = (Deno.env.get("META_CAPI_TOKEN") ?? "").trim();
const h = { apikey: KEY, Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });

async function db(path: string, init: RequestInit = {}) {
  const r = await fetch(`${URL_}/rest/v1/${path}`, { ...init, headers: { ...h, ...(init.headers ?? {}) } });
  const t = await r.text();
  if (!r.ok) throw new Error(`${path}: ${t}`);
  return t ? JSON.parse(t) : null;
}
const rpc = (fn: string, args: unknown) => db(`rpc/${fn}`, { method: "POST", body: JSON.stringify(args) });

async function sha(v: string | null | undefined) {
  if (!v) return null;
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(v));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const TR: Record<string, string> = { "ı": "i", "İ": "i", "ş": "s", "Ş": "s", "ğ": "g", "Ğ": "g", "ü": "u", "Ü": "u", "ö": "o", "Ö": "o", "ç": "c", "Ç": "c" };
const ascii = (s: string) => s.replace(/[ıİşŞğĞüÜöÖçÇ]/g, (c) => TR[c] ?? c).toLowerCase();
const normName = (s?: string | null) => (s ? ascii(s).replace(/[^a-z]/g, "") || null : null);
const normEmail = (s?: string | null) => { const e = (s ?? "").trim().toLowerCase(); return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) ? e : null; };
const normPhone = (s?: string | null) => {
  const d = (s ?? "").replace(/\D/g, "");
  if (d.length === 10 && d.startsWith("5")) return "90" + d;
  if (d.length === 11 && d.startsWith("05")) return "9" + d;
  if (d.length === 12 && d.startsWith("905")) return d;
  return d.length >= 10 ? d : null;
};

Deno.serve(async (req) => {
  try {
    const [ctrl] = await db("sync_control?name=eq.capi&select=token");
    if (!ctrl || req.headers.get("x-sync-token") !== ctrl.token) return json({ error: "yetkisiz" }, 401);
    if (!TOKEN) return json({ ok: false, reason: "META_CAPI_TOKEN tanımlı değil; olaylar kuyrukta bekliyor." });

    const rows = (await rpc("capi_pending", { p_limit: 200 })) as any[];
    if (!rows.length) return json({ ok: true, sent: 0 });

    // Veri kümesine göre grupla
    const groups = new Map<string, any[]>();
    for (const r of rows) {
      const k = `${r.settings?.dataset_id}|${r.settings?.graph_version ?? "v23.0"}|${r.settings?.test_event_code ?? ""}`;
      groups.set(k, [...(groups.get(k) ?? []), r]);
    }
    const out: unknown[] = [];
    for (const [k, list] of groups) {
      const [dataset, version, testCode] = k.split("|");
      if (!dataset) continue;
      const data = await Promise.all(list.map(async (r) => {
        const parts = String(r.full_name ?? "").trim().split(/\s+/).filter(Boolean);
        const fn = normName(parts[0]); const ln = parts.length > 1 ? normName(parts[parts.length - 1]) : null;
        const em = await sha(normEmail(r.email)), ph = await sha(normPhone(r.phone));
        const ud: Record<string, unknown> = {
          em: em ? [em] : undefined,
          ph: ph ? [ph] : undefined,
          fn: fn ? [await sha(fn)] : undefined,
          ln: ln ? [await sha(ln)] : undefined,
          ct: normName(r.city) ? [await sha(normName(r.city))] : undefined,
          country: [await sha("tr")],
          external_id: r.customer_id ? [await sha(`dba-${r.customer_id}`)] : undefined,
          // Reklam tıklama kimlikleri özetlenmeden gönderilir (Meta'nın istediği biçim)
          fbc: r.fbc || undefined,
          fbp: r.fbp || undefined,
        };
        Object.keys(ud).forEach((x) => ud[x] === undefined && delete ud[x]);
        return {
          event_name: r.event_name,
          event_time: r.event_time,
          event_id: r.event_id,
          action_source: r.event_name === "Purchase" ? "phone_call" : "system_generated",
          user_data: ud,
          custom_data: {
            ...(r.value != null ? { value: Number(r.value), currency: "TRY" } : {}),
            ...(r.content ? { content_name: r.content } : {}),
            lead_event_source: "Dijital Bir Adam CRM",
            event_source: "crm",
          },
        };
      }));
      const body: Record<string, unknown> = { data, access_token: TOKEN };
      if (testCode) body.test_event_code = testCode;
      const res = await fetch(`https://graph.facebook.com/${version}/${dataset}/events`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      });
      const resp = await res.json().catch(() => ({}));
      const ids = list.map((r) => r.id);
      // Yanıtta anahtar/kişisel veri yok; yalnız sayılar ve hata mesajı saklanır
      const safe = res.ok ? { events_received: resp.events_received, fbtrace_id: resp.fbtrace_id, test: !!testCode }
                          : { error: resp?.error?.message ?? `HTTP ${res.status}`, code: resp?.error?.code, subcode: resp?.error?.error_subcode };
      await rpc("capi_mark", { p_ids: ids, p_status: res.ok ? "gonderildi" : "hata", p_response: safe });
      out.push({ dataset, count: ids.length, ok: res.ok, ...safe });
    }
    return json({ ok: true, results: out });
  } catch (e) {
    return json({ error: String((e as Error).message ?? e) }, 500);
  }
});
