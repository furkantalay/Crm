/* CRM servis çalışanı: telefon/masaüstü bildirimleri (Web Push). v4: dokununca doğru sayfa. v3: önemli bildirimler kapanmaz, güçlü titreşim. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch { d = { title: "CRM", body: event.data ? event.data.text() : "" }; }
  const title = d.title || "CRM";
  const important = d.kind === "gorev" || d.kind === "program" || d.kind === "odeme" || d.kind === "kutlama" || d.kind === "satis_duyuru" || d.kind === "ekip_hedef" || d.kind === "mvp" || d.kind === "ozet";
  const vib = ["kutlama", "satis_duyuru", "ekip_hedef", "mvp", "rozet"].includes(d.kind) ? [100, 60, 100, 60, 100, 60, 600]
    : d.kind === "odeme" ? [120, 80, 120, 80, 500]
    : important ? [500, 200, 500, 200, 800] : [250, 100, 250];
  const tag = d.tag || "crm-" + Date.now();
  event.waitUntil(self.registration.showNotification(title, {
    body: d.body || "",
    icon: "/icon-192.png",
    badge: "/icon-192.png",
    tag,
    renotify: true,
    requireInteraction: important || !!d.sticky,
    silent: false,
    vibrate: vib,
    data: { url: d.url || "/" },
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || "/", self.location.origin).href;
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const c of all) {
      if (new URL(c.url).origin === self.location.origin) {
        await c.focus();
        // navigate() yalnız kontrol edilen pencerede çalışır; olmazsa sayfaya mesajla yönlendir
        let ok = false;
        if ("navigate" in c) { try { ok = !!(await c.navigate(url)); } catch {} }
        if (!ok) c.postMessage({ type: "navigate", url });
        return;
      }
    }
    await self.clients.openWindow(url);
  })());
});
