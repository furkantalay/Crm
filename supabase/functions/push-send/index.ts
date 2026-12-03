// Web Push gönderici (iPhone ana ekran uygulaması + Android/Chrome + masaüstü)
//  { kind: "notification", id }  (x-sync-token) → bildirimin sahibine
//  { kind: "chat", id }          (x-sync-token) → odadaki diğer üyelere
//  { kind: "test" }              (kullanıcı oturumu) → kendine deneme bildirimi
// VAPID anahtarları app_secrets tablosunda (yalnız service role okur).
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import webpush from "npm:web-push@3.6.7";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const h = { apikey: KEY, Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" };
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-sync-token",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

async function db(path: string, init: RequestInit = {}) {
  const r = await fetch(`${URL_}/rest/v1/${path}`, { ...init, headers: { ...h, Prefer: "return=representation", ...(init.headers ?? {}) } });
  const t = await r.text();
  if (!r.ok) throw new Error(`${path}: ${t}`);
  return t ? JSON.parse(t) : null;
}

let vapidReady = false;
async function vapid() {
  if (vapidReady) return;
  const rows = await db("app_secrets?name=in.(vapid_private,vapid_public)&select=name,value");
  const m = Object.fromEntries(rows.map((r: { name: string; value: string }) => [r.name, r.value]));
  webpush.setVapidDetails("mailto:info@dijitalbiradam.com", m.vapid_public, m.vapid_private);
  vapidReady = true;
}

type Sub = { id: number; endpoint: string; p256dh: string; auth: string; fail_count: number };
const clip = (s: string | null | undefined, n: number) => (s ?? "").length > n ? (s ?? "").slice(0, n - 1) + "…" : (s ?? "");

async function sendTo(userIds: string[], payload: { title: string; body: string; url: string; tag?: string; sticky?: boolean; kind?: string }) {
  if (!userIds.length) return { sent: 0, removed: 0 };
  await vapid();
  const subs: Sub[] = await db(`push_subscriptions?user_id=in.(${userIds.join(",")})&select=id,endpoint,p256dh,auth,fail_count`);
  const data = JSON.stringify({ title: clip(payload.title, 120), body: clip(payload.body, payload.sticky || payload.kind === "rapor" ? 600 : 240), url: payload.url, tag: payload.tag, sticky: !!payload.sticky, kind: payload.kind ?? "genel" });
  let sent = 0, removed = 0;
  await Promise.all(subs.map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, data, { TTL: 86400, urgency: "high" });
      sent++;
      await db(`push_subscriptions?id=eq.${s.id}`, { method: "PATCH", body: JSON.stringify({ last_ok_at: new Date().toISOString(), fail_count: 0 }) });
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode ?? 0;
      if (code === 404 || code === 410 || s.fail_count >= 5) {
        await db(`push_subscriptions?id=eq.${s.id}`, { method: "DELETE" }); removed++;
      } else {
        await db(`push_subscriptions?id=eq.${s.id}`, { method: "PATCH", body: JSON.stringify({ fail_count: s.fail_count + 1 }) });
        console.error("push", code, String((e as Error).message ?? e));
      }
    }
  }));
  return { sent, removed };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const body = await req.json().catch(() => ({}));

    if (body.kind === "test") {
      const jwt = (req.headers.get("Authorization") ?? "").replace("Bearer ", "");
      const ur = await fetch(`${URL_}/auth/v1/user`, { headers: { apikey: KEY, Authorization: `Bearer ${jwt}` } });
      if (!ur.ok) return json({ error: "Giriş gerekli." }, 401);
      const u = await ur.json();
      return json(await sendTo([u.id], { title: "✅ Bildirimler açık", body: "Görevler, hatırlatmalar ve mesajlar artık bu cihaza gelecek.", url: "/", tag: "test" }));
    }

    const [ctrl] = await db("sync_control?name=eq.push&select=token");
    if (!ctrl || req.headers.get("x-sync-token") !== ctrl.token) return json({ error: "yetkisiz" }, 401);
    const id = Number(body.id);
    if (!id) return json({ error: "id gerekli" }, 400);

    if (body.kind === "notification") {
      const [n] = await db(`notifications?id=eq.${id}&select=user_id,title,body,link,sticky,kind`);
      if (!n) return json({ skipped: true });
      return json(await sendTo([n.user_id], { title: n.title, body: n.body ?? "", url: n.link ?? "/bildirimler", tag: n.sticky ? "sabah" : `n${id}`, sticky: n.sticky, kind: n.kind }));
    }

    if (body.kind === "chat") {
      const [m] = await db(`chat_messages?id=eq.${id}&select=room_id,user_id,body,image_path,sender:profiles!user_id(full_name),room:chat_rooms(kind,name)`);
      if (!m) return json({ skipped: true });
      const members = await db(`chat_members?room_id=eq.${m.room_id}&user_id=neq.${m.user_id}&select=user_id`);
      const sender = m.sender?.full_name ?? "Mesaj";
      const isDm = m.room?.kind === "dm";
      const text = m.image_path ? `📷 ${m.body || "Görsel"}` : m.body;
      return json(await sendTo(members.map((x: { user_id: string }) => x.user_id), {
        title: isDm ? `💬 ${sender}` : `💬 ${m.room?.name ?? "Grup"}`,
        body: isDm ? text : `${sender}: ${text}`,
        url: `/mesajlar?oda=${m.room_id}`, tag: `room${m.room_id}`,
      }));
    }
    return json({ error: "bilinmeyen tür" }, 400);
  } catch (e) {
    console.error("push-send", String(e));
    return json({ error: String(e) }, 500);
  }
});
