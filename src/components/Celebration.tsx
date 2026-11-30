"use client";

import { useEffect, useRef } from "react";

const COLORS = ["#f43f5e", "#f59e0b", "#10b981", "#3b82f6", "#a855f7", "#facc15", "#ec4899"];

/** Satış kutlaması: tam ekran konfeti + büyük tebrik yazısı. */
const VARIANT: Record<string, { icon: string; line: string }> = {
  self: { icon: "🏆", line: "Harikasın, böyle devam! 🚀" },
  sale: { icon: "🔔", line: "Sıra sende! Bugün sen de bir satış çıkar 🚀" },
  goal: { icon: "🎯", line: "Hep beraber başarıyoruz! 💪" },
  mvp: { icon: "🏆", line: "Tebrikler şampiyonlar! Bu hafta sıra kimde? 🔥" },
  rozet: { icon: "🏅", line: "Yeni rozet kazandın, koleksiyonun büyüyor! ✨" },
};

export default function Celebration({ title, body, onClose, team, onCheer, variant }: { title: string; body: string | null; onClose: () => void; team?: boolean; onCheer?: () => void; variant?: string }) {
  const v = VARIANT[variant ?? (team ? "sale" : "self")] ?? VARIANT.self;
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const g = c.getContext("2d");
    if (!g) return;
    const resize = () => { c.width = window.innerWidth; c.height = window.innerHeight; };
    resize();
    window.addEventListener("resize", resize);
    type P = { x: number; y: number; vx: number; vy: number; r: number; w: number; h: number; c: string; spin: number };
    const parts: P[] = [];
    const burst = (x: number, n: number) => {
      for (let i = 0; i < n; i++) parts.push({
        x, y: c.height + 10, vx: (Math.random() - 0.5) * 14, vy: -(12 + Math.random() * 14), r: Math.random() * Math.PI,
        w: 6 + Math.random() * 8, h: 10 + Math.random() * 10, c: COLORS[i % COLORS.length], spin: (Math.random() - 0.5) * 0.4,
      });
    };
    burst(c.width * 0.2, 120); burst(c.width * 0.8, 120);
    const t2 = setTimeout(() => { burst(c.width * 0.5, 160); }, 700);
    const t3 = setTimeout(() => { burst(c.width * 0.3, 100); burst(c.width * 0.7, 100); }, 1600);
    let raf = 0;
    const tick = () => {
      g.clearRect(0, 0, c.width, c.height);
      for (const p of parts) {
        p.vy += 0.35; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.r += p.spin;
        g.save(); g.translate(p.x, p.y); g.rotate(p.r); g.fillStyle = p.c; g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); g.restore();
      }
      for (let i = parts.length - 1; i >= 0; i--) if (parts[i].y > c.height + 40 && parts[i].vy > 0) parts.splice(i, 1);
      raf = requestAnimationFrame(tick);
    };
    tick();
    const auto = setTimeout(onClose, 15000);
    return () => { cancelAnimationFrame(raf); clearTimeout(t2); clearTimeout(t3); clearTimeout(auto); window.removeEventListener("resize", resize); };
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/70 p-4" onClick={onClose}>
      <canvas ref={canvas} className="pointer-events-none absolute inset-0" />
      <div className="relative max-w-lg animate-[pop_.5s_ease-out] rounded-3xl bg-gradient-to-br from-amber-300 via-orange-400 to-rose-500 p-1 shadow-2xl"
           onClick={(e) => e.stopPropagation()}>
        <div className="rounded-[1.4rem] bg-white px-8 py-8 text-center">
          <div className="text-7xl">{v.icon}</div>
          <div className="mt-3 text-3xl font-black tracking-tight text-slate-900">{title}</div>
          {body && <div className="mt-3 space-y-1 text-base text-slate-700">{body.split(" · ").filter((x) => !x.startsWith("Tebrik etmek")).map((x, i) => <div key={i}>{x}</div>)}</div>}
          <div className="mt-4 text-lg font-semibold text-orange-600">{v.line}</div>
          {team ? (
            <div className="mt-6 flex justify-center gap-2">
              <button type="button" onClick={onCheer} className="rounded-full bg-fuchsia-600 px-6 py-3 text-lg font-bold text-white hover:bg-fuchsia-700">👏 Tebrik et</button>
              <button type="button" onClick={onClose} className="rounded-full bg-slate-900 px-6 py-3 text-lg font-bold text-white hover:bg-slate-700">Devam 💪</button>
            </div>
          ) : (
            <button type="button" onClick={onClose} className="mt-6 rounded-full bg-slate-900 px-8 py-3 text-lg font-bold text-white hover:bg-slate-700">Devam 💪</button>
          )}
        </div>
      </div>
      <style>{`@keyframes pop{0%{transform:scale(.5);opacity:0}70%{transform:scale(1.06)}100%{transform:scale(1);opacity:1}}`}</style>
    </div>
  );
}
