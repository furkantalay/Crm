// Analist (Fhurkan) → Furkan mesajı: bir satışçıya/ekipten birine iş düşüyorsa
// Furkan adına o kişiye mesaj atar + takip görevi açar, analiste "hallediyorum" der.
// Tetikleyici: chat_messages AFTER INSERT (analist_relay_trigger) → POST { id } ?token=<sync_control 'ghost'>
// Ekibe giden mesajlarda analistten hiç bahsedilmez; mesaj Furkan'ın kendi fark ettiği şeymiş gibi yazılır.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const AI_KEY = (Deno.env.get("ANTHROPIC_API_KEY") ?? "").trim();
const MODEL = Deno.env.get("GHOST_MODEL") ?? "claude-sonnet-5-5";
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "content-type": "application/json" } });
const enc = encodeURIComponent;

async function db(path: string, init?: RequestInit) {
  const r = await fetch(`${URL_}/rest/v1/${path}`, {
    ...init, headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, "content-type": "application/json", Prefer: "return=representation", ...(init?.headers ?? {}) },
  });
  if (!r.ok) console.error("db", path.split("?")[0], r.status, (await r.text()).slice(0, 300));
  return r.ok ? r.json().catch(() => null) : null;
}
const norm = (s: string) => s.toLocaleLowerCase("tr-TR").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ı/g, "i").trim();
const nice = (s: string) => s.toLocaleLowerCase("tr-TR").replace(/(^|\s)(\S)/g, (_m, a, b) => a + b.toLocaleUpperCase("tr-TR"));

async function ask(system: string, user: string) {
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": AI_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: MODEL, max_tokens: 1500, system, messages: [{ role: "user", content: user }] }),
  });
  const b = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(b?.error?.message ?? "AI hata");
  return (b.content ?? []).map((c: { text?: string }) => c.text ?? "").join("").trim();
}

async function dmRoom(company: string, a: string, b: string, by: string) {
  const key = [a, b].sort().join(":");
  let [room] = (await db(`chat_rooms?company_id=eq.${company}&dm_key=eq.${enc(key)}&select=id`)) ?? [];
  if (!room) {
    [room] = (await db("chat_rooms", { method: "POST", body: JSON.stringify({ company_id: company, kind: "dm", dm_key: key, created_by: by }) })) ?? [];
    if (room) await db("chat_members", { method: "POST", body: JSON.stringify([{ room_id: room.id, user_id: a }, { room_id: room.id, user_id: b }]) });
  }
  return room?.id as number | undefined;
}

const SYSTEM = `Sen Furkan Talay'ın (Dijital Bir Adam kurucusu) CRM asistanısın. Furkan'ın ekibinin çalışmalarını uzaktan analiz eden gizli bir analist Furkan'a mesaj yazıyor. Görevin: mesajda ekipten belirli birine düşen bir eksiklik, takip ya da hatırlatma varsa bunu o kişiye Furkan'ın ağzından iletmek.

Yalnız şu JSON'u döndür, başka hiçbir şey yazma:
{"action":"relay"|"none","items":[{"assignee":"EKİP LİSTESİNDEKİ AD (aynen)","customer":"müşteri adı ya da boş","title":"görev başlığı (kısa, emir kipi; ör. Evrim Hanım'ı bugün ara)","message":"kişiye gidecek mesaj","today":true|false}],"reply":"analiste Furkan'ın ağzından kısa cevap"}

KURALLAR:
- action "relay": mesaj ekipten belirli bir kişinin yapması gereken somut bir iş/takip/eksiklik bildiriyorsa (ör. "X müşteriyi aramadı", "bugün tekrar aranmalı", "hatırlatır mısın"). Bir mesajda birden fazla kişi/iş varsa her biri ayrı item.
- action "none": Furkan'a soru, fikir, genel değerlendirme, sohbet, teşekkür ya da kişi belli değilse. O zaman items boş, reply boş.
- assignee yalnız verilen EKİP listesinden olabilir; emin değilsen o işi ekleme.
- message: Furkan ekibine yazıyor; "sen" diye, samimi, kısa ve net (1-3 cümle). Müşteri adını, önceki görüşmeyi (tarih, verilen fiyat, söz) ve yapılacak işi yaz. Analistten, raporlamadan, "bana iletildi"den ASLA bahsetme; Furkan kendisi fark etmiş gibi yaz (ör. "Şevval, Evrim Hanım'la 1'inde görüşmüşsün, 19 bin vermişsin, cumartesiye kadar dönecekti. Bugün mutlaka arayalım lütfen."). Mesaja hitap olarak kişinin adıyla başla (normal yazımla, ör. Şevval, Aynur, İrem).
- today: mesajda "bugün" geçiyorsa ya da iş acilse true.
- reply: kısa ve doğal, Furkan'ın ağzından (ör. "Hallediyorum 👍 Şevval'e ilettim, takibe aldım."). Birden fazla kişiyse hepsini say.`;

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "POST" }, 405);
  try {
    const token = new URL(req.url).searchParams.get("token") ?? req.headers.get("x-sync-token");
    const [ctrl] = (await db("sync_control?name=eq.ghost&select=token")) ?? [];
    if (!ctrl || token !== ctrl.token) return json({ error: "yetkisiz" }, 401);
    if (!AI_KEY) return json({ ok: false, error: "AI anahtarı yok" });

    const { id, dry } = await req.json().catch(() => ({})) as { id?: number; dry?: boolean };
    const [msg] = (await db(`chat_messages?id=eq.${Number(id)}&select=id,room_id,company_id,user_id,body`)) ?? [];
    if (!msg?.body?.trim()) return json({ ok: true, skip: "boş" });
    const [sender] = (await db(`profiles?id=eq.${msg.user_id}&select=role`)) ?? [];
    if (sender?.role !== "analist") return json({ ok: true, skip: "analist değil" });
    const [co] = (await db(`companies?id=eq.${msg.company_id}&select=owner:settings->>analist_owner,relay:settings->>analist_relay`)) ?? [];
    const owner: string = co?.owner || "8a858291-258e-45d1-9dd9-2c02d05d93ad";
    if (co?.relay === "off") return json({ ok: true, skip: "kapalı" });
    const members = ((await db(`chat_members?room_id=eq.${msg.room_id}&select=user_id`)) ?? []).map((m: { user_id: string }) => m.user_id);
    if (!members.includes(owner)) return json({ ok: true, skip: "sahip odası değil" });

    const staff = ((await db(`profiles?company_id=eq.${msg.company_id}&is_active=eq.true&role=in.(satisci,dataci,yonetici,teknik)&select=id,full_name,role`)) ?? [])
      .filter((p: { full_name: string }) => !/^(web|teknik destek)$/i.test(p.full_name.trim()));
    const recent = ((await db(`chat_messages?room_id=eq.${msg.room_id}&id=lt.${msg.id}&deleted_at=is.null&select=user_id,body&order=id.desc&limit=4`)) ?? []).reverse();
    const ctx = recent.map((m: { user_id: string; body: string }) => `${m.user_id === owner ? "Furkan" : "Analist"}: ${String(m.body ?? "").slice(0, 300)}`).join("\n");

    const out = await ask(SYSTEM,
      `EKİP: ${staff.map((p: { full_name: string; role: string }) => `${p.full_name} (${p.role})`).join(", ")}\n\nÖnceki mesajlar:\n${ctx || "-"}\n\nYENİ MESAJ (analistten): ${msg.body}`);
    let plan: { action?: string; items?: { assignee: string; customer?: string; title: string; message: string; today?: boolean }[]; reply?: string };
    try { plan = JSON.parse(out.replace(/^```(json)?|```$/g, "").trim()); } catch { return json({ ok: false, error: "plan okunamadı" }); }
    if (dry) return json({ ok: true, dry: true, plan });
    if (plan.action !== "relay" || !plan.items?.length) return json({ ok: true, action: "none" });

    const ist = new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);
    const done: string[] = [];
    for (const it of plan.items) {
      const p = staff.find((s: { full_name: string }) => norm(s.full_name) === norm(it.assignee))
        ?? staff.find((s: { full_name: string }) => norm(s.full_name).split(" ")[0] === norm(it.assignee).split(" ")[0]);
      if (!p || !it.message?.trim()) continue;
      let customerId: number | null = null;
      const cn = String(it.customer ?? "").replace(/\b(hanım|bey|hanim)\b/gi, "").trim();
      if (cn.length >= 3) {
        const hits = (await db(`customers?company_id=eq.${msg.company_id}&assigned_to=eq.${p.id}&full_name=ilike.${enc(`*${cn}*`)}&select=id&limit=2`)) ?? [];
        if (hits.length === 1) customerId = hits[0].id;
      }
      const room = await dmRoom(msg.company_id, owner, p.id, owner);
      if (room) await db("chat_messages", { method: "POST", body: JSON.stringify({ room_id: room, company_id: msg.company_id, user_id: owner, body: it.message.trim(), customer_id: customerId }) });
      await db("tasks", { method: "POST", body: JSON.stringify({
        company_id: msg.company_id, created_by: owner, assignee: p.id, title: String(it.title || it.message).slice(0, 200),
        details: it.message.trim(), due_at: it.today ? `${ist}T17:00:00+03:00` : null, source: "analist", customer_id: customerId,
      }) });
      done.push(nice(p.full_name));
    }
    if (done.length) {
      const reply = (plan.reply?.trim() || `Hallediyorum 👍 ${done.join(", ")} ile ilgilendim, takibe aldım.`).slice(0, 500);
      await db("chat_messages", { method: "POST", body: JSON.stringify({ room_id: msg.room_id, company_id: msg.company_id, user_id: owner, body: reply }) });
    }
    return json({ ok: true, relayed: done });
  } catch (e) {
    console.error("ghost-relay", (e as Error).message);
    return json({ ok: false, error: "işlenemedi" });
  }
});
