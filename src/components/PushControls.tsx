"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

/** Bildirimler sayfası: telefon bildirimi kurulum çubuğunu yeniden göster / deneme bildirimi gönder. */
export default function PushControls() {
  const [msg, setMsg] = useState<string | null>(null);
  const show = () => { try { localStorage.removeItem("push_hide"); } catch {} location.reload(); };
  const test = async () => {
    setMsg("Gönderiliyor…");
    const { data, error } = await createClient().functions.invoke("push-send", { body: { kind: "test" } });
    if (error) setMsg("Gönderilemedi.");
    else if (!data?.sent) setMsg("Bu hesapta bildirimi açık cihaz yok. Önce \"Telefon bildirimlerini kur\" ile açın.");
    else setMsg(`Deneme bildirimi ${data.sent} cihaza gönderildi.`);
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" onClick={show} className="btn-light">📱 Telefon bildirimlerini kur</button>
      <button type="button" onClick={test} className="btn-light">Deneme bildirimi</button>
      {msg && <span className="text-xs text-slate-600">{msg}</span>}
    </div>
  );
}
