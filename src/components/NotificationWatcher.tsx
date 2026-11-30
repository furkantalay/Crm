"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { playFor, unlockAudio } from "@/lib/tones";
import Celebration from "@/components/Celebration";

/** Push açıksa bildirimi servis çalışanı gösterir; burada ikinci kez gösterme. */
const pushOn = () => { try { return localStorage.getItem("push_on") === "1"; } catch { return false; } };

type N = { id: number; title: string; body: string | null; link: string | null; created_at: string; kind?: string };

let blinkTimer: ReturnType<typeof setInterval> | null = null;
/** Sekme arka plandayken başlık yanıp söner. */
function blink(text: string) {
  if (blinkTimer) return;
  const orig = document.title; let on = false;
  blinkTimer = setInterval(() => { on = !on; document.title = on ? `🔔 ${text}` : orig; }, 1000);
  const stopBlink = () => { if (blinkTimer) clearInterval(blinkTimer); blinkTimer = null; document.title = orig; document.removeEventListener("visibilitychange", stopBlink); };
  document.addEventListener("visibilitychange", stopBlink);
}

const IMPORTANT = new Set(["gorev", "program", "odeme", "ozet"]);
const PARTY = ["kutlama", "ekip_hedef", "mvp", "satis_duyuru", "rozet"];
const STYLE: Record<string, string> = {
  gorev: "border-l-8 border-amber-500 bg-amber-50", program: "border-l-8 border-red-500 bg-red-50",
  odeme: "border-l-8 border-green-600 bg-green-50", kutlama: "border-l-8 border-fuchsia-500 bg-fuchsia-50", satis_duyuru: "border-l-8 border-amber-400 bg-amber-50", ozet: "border-l-8 border-indigo-500 bg-indigo-50", tebrik: "border-l-8 border-fuchsia-400 bg-fuchsia-50",
};

/** Yeni bildirimleri anlık (Realtime) ve 20 sn'de bir yoklayarak alır; ekranda büyük kutu + yüksek ses + (izin varsa) tarayıcı bildirimi gösterir. */
export default function NotificationWatcher({ meId }: { meId?: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const pathRef = useRef(pathname);
  pathRef.current = pathname;
  const chatSeen = useRef<Map<number, number> | null>(null);
  const [toasts, setToasts] = useState<N[]>([]);
  const [party, setParty] = useState<N | null>(null);
  const seen = useRef<Set<number>>(new Set());
  const since = useRef<string>(new Date().toISOString());

  useEffect(() => {
    const supabase = createClient();
    let stop = false;


    const checkChat = async () => {
      const { data } = await supabase.rpc("chat_my_rooms");
      const rows = (data ?? []) as { room_id: number; title: string | null; unread: number; last_body: string | null; last_user: string | null; kind: string }[];
      const prev = chatSeen.current;
      const next = new Map(rows.map((r) => [r.room_id, r.unread]));
      chatSeen.current = next;
      if (!prev) return; // ilk yoklama: yalnız başlangıç değeri
      const fresh = rows.filter((r) => r.unread > (prev.get(r.room_id) ?? 0));
      if (!fresh.length) return;
      if (!pathRef.current.startsWith("/mesajlar")) {
        const toastRows: N[] = fresh.map((r) => ({ id: -r.room_id * 1000 - r.unread, title: `💬 ${r.title ?? "Mesaj"}`,
          body: r.last_body ? `${r.kind !== "dm" && r.last_user ? r.last_user + ": " : ""}${r.last_body}` : null, link: `/mesajlar?oda=${r.room_id}`, created_at: "" }));
        setToasts((t) => [...t.filter((x) => !toastRows.some((y) => y.id === x.id)), ...toastRows].slice(-4));
        playFor("genel");
        if (typeof Notification !== "undefined" && Notification.permission === "granted" && document.visibilityState === "hidden" && !pushOn()) {
          toastRows.forEach((n) => { try { const x = new Notification(n.title, { body: n.body ?? "" }); x.onclick = () => { window.focus(); router.push(n.link!); }; } catch {} });
        }
      }
      router.refresh();
    };

    const handle = (rows: N[]) => {
      const fresh = rows.filter((n) => !seen.current.has(n.id));
      if (!fresh.length) return;
      fresh.forEach((n) => seen.current.add(n.id));
      const last = fresh[fresh.length - 1].created_at;
      if (last > since.current) since.current = last;
      const cheer = PARTY.map((k) => fresh.find((n) => n.kind === k)).find(Boolean);
      if (cheer) setParty(cheer);
      const rest = fresh.filter((n) => n !== cheer);
      if (rest.length) setToasts((t) => [...t, ...rest].slice(-5));
      const kinds = fresh.map((x) => x.kind ?? "genel");
      playFor(kinds.includes("kutlama") || kinds.includes("rozet") ? "kutlama" : kinds.includes("ekip_hedef") || kinds.includes("mvp") || kinds.includes("satis_duyuru") ? "satis_duyuru" : kinds.includes("tebrik") ? "tebrik" : kinds.includes("gorev") ? "gorev" : kinds.includes("program") ? "program" : kinds.includes("odeme") ? "odeme" : "genel");
      try { if ("vibrate" in navigator && kinds.some((k) => IMPORTANT.has(k) || PARTY.includes(k))) navigator.vibrate([300, 120, 300, 120, 500]); } catch {}
      if (document.visibilityState === "hidden") blink(rest[0]?.title ?? cheer?.title ?? "Yeni bildirim");
      if (typeof Notification !== "undefined" && Notification.permission === "granted" && document.visibilityState === "hidden" && !pushOn()) {
        fresh.forEach((n) => { try { const x = new Notification(n.title, { body: n.body ?? "", requireInteraction: IMPORTANT.has(n.kind ?? "") }); x.onclick = () => { window.focus(); if (n.link) router.push(n.link); }; } catch {} });
      }
      router.refresh(); // zil sayacını güncelle
    };

    const check = async () => {
      checkChat().catch(() => undefined);
      if (stop) return;
      const { data } = await supabase.from("notifications").select("id, title, body, link, created_at, kind")
        .is("read_at", null).gt("created_at", since.current).order("created_at", { ascending: true }).limit(5);
      if (data?.length) handle(data as N[]);
    };
    // Anlık: yeni bildirim satırı gelir gelmez (RLS yalnız kişinin kendi bildirimlerini yollar)
    const ch = supabase.channel("my-notifications")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications", ...(meId ? { filter: `user_id=eq.${meId}` } : {}) },
        (p) => handle([p.new as N]))
      .subscribe();
    const unlock = () => unlockAudio();
    window.addEventListener("pointerdown", unlock, { once: false, passive: true });
    window.addEventListener("keydown", unlock, { passive: true });
    const t = setInterval(check, 20_000);
    check();
    return () => {
      stop = true; clearInterval(t); supabase.removeChannel(ch);
      window.removeEventListener("pointerdown", unlock); window.removeEventListener("keydown", unlock);
    };
  }, [router, meId]);

  const close = (id: number) => setToasts((t) => t.filter((x) => x.id !== id));

  // Önemsiz bildirimler 20 sn sonra kendiliğinden kapanır; görev/program/ödeme kapatılana kadar kalır.
  useEffect(() => {
    const t = setInterval(() => setToasts((list) => list.filter((n) => IMPORTANT.has(n.kind ?? "") || !n.created_at || Date.now() - new Date(n.created_at).getTime() < 20_000)), 5000);
    return () => clearInterval(t);
  }, []);

  return (
    <>
      {party && <Celebration title={party.title} body={party.body} onClose={() => setParty(null)}
        team={party.kind === "satis_duyuru"} variant={({ kutlama: "self", satis_duyuru: "sale", ekip_hedef: "goal", mvp: "mvp", rozet: "rozet" } as Record<string, string>)[party.kind ?? ""]}
        onCheer={() => { const l = party.link; setParty(null); if (l) router.push(l); }} />}
      <div className="fixed bottom-4 right-4 z-50 flex w-96 max-w-[calc(100vw-2rem)] flex-col gap-2">
        {toasts.map((n) => (
          <div key={n.id} className={`animate-[nIn_.35s_ease-out] rounded-xl border border-slate-200 p-4 shadow-2xl ring-1 ring-black/5 ${STYLE[n.kind ?? ""] ?? "bg-white"}`}>
            <div className="flex items-start gap-2">
              <div className="flex-1">
                <div className="text-base font-bold text-slate-900">{n.title}</div>
                {n.body && <div className="mt-0.5 text-sm text-slate-700">{n.body}</div>}
              </div>
              <button type="button" onClick={() => close(n.id)} className="text-lg text-slate-400 hover:text-slate-700">✕</button>
            </div>
            {n.link && <Link href={n.link} onClick={() => close(n.id)} className="mt-2 inline-block rounded-lg bg-slate-900 px-3 py-1 text-sm font-semibold text-white hover:bg-slate-700">Aç →</Link>}
          </div>
        ))}
      </div>
      <style>{`@keyframes nIn{0%{transform:translateX(120%);opacity:0}70%{transform:translateX(-4%)}100%{transform:translateX(0);opacity:1}}`}</style>
    </>
  );
}
