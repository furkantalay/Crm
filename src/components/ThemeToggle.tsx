"use client";

import { useEffect, useState } from "react";

/** Açık / koyu tema (bu cihazda hatırlanır). */
export default function ThemeToggle() {
  const [dark, setDark] = useState(false);
  useEffect(() => { setDark(document.documentElement.classList.contains("dark")); }, []);
  const set = (d: boolean) => {
    setDark(d);
    document.documentElement.classList.toggle("dark", d);
    try { localStorage.setItem("theme", d ? "dark" : "light"); } catch {}
  };
  return (
    <div className="flex gap-2">
      <button type="button" onClick={() => set(false)} className={`rounded-lg px-4 py-2 text-sm font-medium ring-1 ${!dark ? "bg-slate-900 text-white ring-slate-900" : "ring-slate-300"}`}>☀️ Açık</button>
      <button type="button" onClick={() => set(true)} className={`rounded-lg px-4 py-2 text-sm font-medium ring-1 ${dark ? "bg-slate-900 text-white ring-slate-900" : "ring-slate-300"}`}>🌙 Koyu</button>
    </div>
  );
}
