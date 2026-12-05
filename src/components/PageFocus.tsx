"use client";
import { useEffect } from "react";
import { usePathname } from "next/navigation";

// Sayfa değişince doğru yere götürür:
//  - Sayfada data-focus işaretli bir alan varsa (ör. asistana yazma kutusu) oraya kaydırır,
//    masaüstünde içindeki yazı alanına imleci koyar (telefonda klavye açılmasın diye sadece kaydırır).
//  - Yoksa sayfanın en üstüne çıkar (önceki sayfanın kaydırma konumu kalmasın).
//  - Adreste #bolum varsa ona dokunmaz; tarayıcı o bölüme gider.
export default function PageFocus() {
  const path = usePathname();
  useEffect(() => {
    if (window.location.hash) return;
    const t = setTimeout(() => {
      const el = document.querySelector<HTMLElement>("[data-focus]");
      if (!el) { window.scrollTo({ top: 0 }); return; }
      el.scrollIntoView({ block: "center" });
      const touch = window.matchMedia("(pointer: coarse)").matches;
      if (!touch) el.querySelector<HTMLElement>("textarea, input:not([type=hidden])")?.focus({ preventScroll: true });
    }, 60);
    return () => clearTimeout(t);
  }, [path]);
  return null;
}
