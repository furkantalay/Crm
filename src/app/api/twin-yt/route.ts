import { timingSafeEqual } from "node:crypto";

// Dijital ikiz: YouTube oynatma listesi / video konuşma metni çekici. Gizli başlıkla korunur.
export const maxDuration = 60;
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const H = { "user-agent": UA, "accept-language": "tr-TR,tr;q=0.9", cookie: "CONSENT=YES+1; SOCS=CAI" };

function authorized(req: Request) {
  const want = process.env.TWIN_DATA_TOKEN ?? "";
  const got = req.headers.get("x-twin-token") ?? "";
  return want.length > 20 && got.length === want.length && timingSafeEqual(Buffer.from(got), Buffer.from(want));
}

function initialData(html: string, key: string) {
  const i = html.indexOf(key);
  if (i < 0) return null;
  const start = html.indexOf("{", i);
  let depth = 0;
  for (let j = start; j < html.length; j++) {
    const ch = html[j];
    if (ch === "{") depth++;
    else if (ch === "}") { depth--; if (depth === 0) { try { return JSON.parse(html.slice(start, j + 1)); } catch { return null; } } }
    else if (ch === '"') { j++; while (j < html.length && html[j] !== '"') { if (html[j] === "\\") j++; j++; } }
  }
  return null;
}

function textOf(t: unknown): string {
  if (!t || typeof t !== "object") return typeof t === "string" ? t : "";
  const o = t as Record<string, unknown>;
  if (typeof o.simpleText === "string") return o.simpleText;
  if (typeof o.content === "string") return o.content;
  if (Array.isArray(o.runs)) return o.runs.map((r: { text?: string }) => r.text ?? "").join("");
  return "";
}

async function playlist(list: string) {
  const html = await (await fetch(`https://www.youtube.com/playlist?list=${encodeURIComponent(list)}&hl=tr`, { headers: H })).text();
  const data = initialData(html, "ytInitialData");
  const out: { id: string; title: string }[] = [];
  const seen = new Set<string>();
  const walk = (n: unknown) => {
    if (!n || typeof n !== "object") return;
    if (Array.isArray(n)) { n.forEach(walk); return; }
    const o = n as Record<string, unknown>;
    const pv = o.playlistVideoRenderer as Record<string, unknown> | undefined;
    if (pv && typeof pv.videoId === "string" && !seen.has(pv.videoId)) { seen.add(pv.videoId); out.push({ id: pv.videoId, title: textOf(pv.title) }); }
    const lv = o.lockupViewModel as Record<string, unknown> | undefined;
    if (lv && typeof lv.contentId === "string" && lv.contentType === "LOCKUP_CONTENT_TYPE_VIDEO" && !seen.has(lv.contentId)) {
      const md = (lv.metadata as Record<string, Record<string, unknown>> | undefined)?.lockupMetadataViewModel;
      seen.add(lv.contentId); out.push({ id: lv.contentId, title: textOf(md?.title) });
    }
    for (const v of Object.values(o)) walk(v);
  };
  walk(data);
  if (!out.length) {
    for (const m of html.matchAll(/"videoId":"([\w-]{11})","playlistId":"/g)) if (!seen.has(m[1])) { seen.add(m[1]); out.push({ id: m[1], title: "" }); }
  }
  const t = html.match(/<title>(.*?)<\/title>/);
  return { list, title: t ? t[1].replace(/ - YouTube$/, "") : list, videos: out };
}

async function transcript(v: string) {
  const html = await (await fetch(`https://www.youtube.com/watch?v=${v}&hl=tr`, { headers: H })).text();
  const pr = initialData(html, "ytInitialPlayerResponse");
  const title: string = pr?.videoDetails?.title ?? v;
  const desc: string = pr?.videoDetails?.shortDescription ?? "";
  const tracks: { baseUrl: string; languageCode: string; kind?: string }[] = pr?.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [];
  const tr = tracks.find((t) => t.languageCode === "tr" && t.kind !== "asr") ?? tracks.find((t) => t.languageCode === "tr") ?? tracks[0];
  if (!tr) return { id: v, title, desc, text: "", error: "altyazı yok", status: pr?.playabilityStatus?.status ?? null };
  const res = await fetch(tr.baseUrl + "&fmt=json3", { headers: H });
  const raw = await res.text();
  let text = "";
  try {
    const j = JSON.parse(raw);
    text = (j.events ?? []).map((e: { segs?: { utf8: string }[] }) => (e.segs ?? []).map((s) => s.utf8).join("")).join(" ");
  } catch {
    text = raw.replace(/<[^>]+>/g, " ");
  }
  text = text.replace(/\s+/g, " ").trim();
  return { id: v, title, desc, lang: tr.languageCode, auto: tr.kind === "asr", text, error: text ? null : `boş (${res.status})` };
}

export async function GET(req: Request) {
  if (!authorized(req)) return new Response("Not found", { status: 404 });
  const u = new URL(req.url);
  try {
    if (u.searchParams.get("list")) return Response.json(await playlist(u.searchParams.get("list")!));
    if (u.searchParams.get("v")) return Response.json(await transcript(u.searchParams.get("v")!));
  } catch (e) {
    return Response.json({ error: String(e) }, { status: 500 });
  }
  return new Response("Not found", { status: 404 });
}
