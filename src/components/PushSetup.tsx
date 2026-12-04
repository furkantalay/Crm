"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

const VAPID_PUBLIC = "BK15zLsfmA4OyQ7Snz9jMkkVzEHVukUKT7Ks9IcTBcHHXdfWB6Uhe0lSihfkBYUuqW4D7aXHo9k10Wk54Vc1kLk";

function b64ToBytes(b64: string) {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

type State = "loading" | "unsupported" | "ios-install" | "off" | "denied" | "on";

async function saveSub(sub: PushSubscription, companyId: string, userId: string) {
  const j = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
  const supabase = createClient();
  // Aynı cihaz başka kullanıcıyla da açılmış olabilir: önce kendi kaydımızı temizle, sonra ekle
  await supabase.from("push_subscriptions").delete().eq("endpoint", j.endpoint);
  const { error } = await supabase.from("push_subscriptions").insert({
    company_id: companyId, user_id: userId, endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth,
    user_agent: navigator.userAgent.slice(0, 200),
  });
  if (error && !/duplicate/i.test(error.message)) throw error;
}

/** Telefon / masaüstü bildirimlerini açar. iPhone'da CRM önce "Ana Ekrana Ekle" ile kurulmalı. */
export default function PushSetup({ userId, companyId }: { userId: string; companyId: string }) {
  const [state, setState] = useState<State>("loading");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [hidden, setHidden] = useState(false);

  // Bildirime dokununca servis çalışanı açık pencereye "şu sayfaya git" der
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const onMsg = (e: MessageEvent) => {
      const d = e.data as { type?: string; url?: string } | null;
      if (d?.type === "navigate" && d.url) {
        const u = new URL(d.url, window.location.origin);
        if (u.origin === window.location.origin && u.href !== window.location.href) window.location.assign(u.href);
      }
    };
    navigator.serviceWorker.addEventListener("message", onMsg);
    return () => navigator.serviceWorker.removeEventListener("message", onMsg);
  }, []);

  useEffect(() => {
    (async () => {
      try { if (localStorage.getItem("push_hide") === "1") setHidden(true); } catch {}
      const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
      const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || typeof Notification === "undefined") {
        setState(ios && !standalone ? "ios-install" : "unsupported"); return;
      }
      const reg = await navigator.serviceWorker.register("/sw.js");
      if (Notification.permission === "denied") { setState("denied"); return; }
      const sub = await reg.pushManager.getSubscription();
      if (sub && Notification.permission === "granted") {
        await saveSub(sub, companyId, userId).catch(() => undefined); // kayıt tazele / kullanıcı değiştiyse devral
        try { localStorage.setItem("push_on", "1"); } catch {}
        setState("on");
      } else setState("off");
    })().catch(() => setState("unsupported"));
  }, [userId, companyId]);

  async function enable() {
    setBusy(true); setMsg(null);
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") { setState(perm === "denied" ? "denied" : "off"); return; }
      const reg = await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription())
        ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(VAPID_PUBLIC) });
      await saveSub(sub, companyId, userId);
      try { localStorage.setItem("push_on", "1"); } catch {}
      setState("on");
      await createClient().functions.invoke("push-send", { body: { kind: "test" } });
      setMsg("Açıldı. Birkaç saniye içinde deneme bildirimi gelecek.");
    } catch (e) {
      setMsg("Açılamadı: " + String((e as Error)?.message ?? e));
    } finally { setBusy(false); }
  }

  const hide = () => { setHidden(true); try { localStorage.setItem("push_hide", "1"); } catch {} };

  if (state === "loading" || state === "unsupported" || hidden && state !== "on") return null;
  if (state === "on") return msg ? <Bar onClose={() => setMsg(null)}>{msg}</Bar> : null;

  return (
    <Bar onClose={hide}>
      {state === "ios-install" && <>📱 iPhone&apos;da bildirim almak için: Safari&apos;de alttaki <b>Paylaş</b> (⬆︎) → <b>Ana Ekrana Ekle</b>. Sonra CRM&apos;i ana ekrandaki simgeden açın.</>}
      {state === "denied" && <>🔕 Bildirimler bu cihazda engellenmiş. Telefon ayarlarından (iPhone: Ayarlar → Bildirimler → CRM) izin verin.</>}
      {state === "off" && (
        <span className="flex flex-wrap items-center gap-2">
          📱 Görev, hatırlatma ve mesajlar telefonunuza bildirim olarak gelsin mi?
          <button type="button" onClick={enable} disabled={busy} className="rounded-lg bg-white px-3 py-1 font-semibold text-slate-900">
            {busy ? "Açılıyor…" : "Bildirimleri aç"}
          </button>
        </span>
      )}
      {msg && <div className="mt-1 text-xs">{msg}</div>}
    </Bar>
  );
}

function Bar({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  return (
    <div className="fixed inset-x-2 bottom-2 z-40 rounded-xl bg-slate-900 px-4 py-3 text-sm text-white shadow-xl sm:left-4 sm:right-auto sm:max-w-md"
         style={{ marginBottom: "env(safe-area-inset-bottom)" }}>
      <div className="flex items-start gap-3"><div className="flex-1">{children}</div>
        <button type="button" onClick={onClose} className="text-slate-400 hover:text-white">✕</button></div>
    </div>
  );
}
