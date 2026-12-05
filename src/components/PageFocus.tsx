"use client";
import { useEffect } from "react";
import { usePathname, useSearchParams } from "next/navigation";

// Sayfa değişince doğru yere götürür:
//  - Sayfada data-focus işaretli bir alan varsa (ör. asistana yazma kutusu) oraya kaydırır,
//    masaüstünde içindeki yazı alanına imleci koyar (telefonda klavye açılmasın diye sadece kaydırır).
//  - Yoksa sayfanın en üstüne çıkar (önceki sayfanın kaydırma konumu kalmasın).
//  - data-focus="start" ise alanın üstünü ekranın üstüne getirir (ör. açık sohbet).
//  - Adreste #bolum varsa ona dokunmaz; tarayıcı o bölüme gider.
export default function PageFocus() {
  const path = usePathname();
  const qs = useSearchParams().toString();
  useEffect(() => {
    if (window.location.hash) return;
    const t = setTimeout(() => {
      const el = document.querySelector<HTMLElement>("[data-focus]");
      if (!el) { window.scrollTo({ top: 0 }); return; }
      el.scrollIntoView({ block: el.dataset.focus === "start" ? "start" : "center" });
      const touch = window.matchMedia("(pointer: coarse)").matches;
      if (!touch) el.querySelector<HTMLElement>("textarea, input:not([type=hidden])")?.focus({ preventScroll: true });
    }, 60);
    return () => clearTimeout(t);
  }, [path, qs]);
  return null;
}
