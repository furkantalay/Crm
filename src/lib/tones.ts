/** Bildirim sesleri: dosya gerektirmeden tarayıcıda sentezlenir (WebAudio). */
export type ToneId = "zil" | "melodi" | "dikkat" | "kasa" | "bip" | "sessiz";
export type NotifyKind = "genel" | "odeme" | "program" | "gorev";

export const TONES: { id: ToneId; label: string }[] = [
  { id: "zil", label: "🔔 Zil" },
  { id: "melodi", label: "🎵 Melodi" },
  { id: "dikkat", label: "📣 Dikkat" },
  { id: "kasa", label: "💰 Kasa" },
  { id: "bip", label: "· Kısa bip" },
  { id: "sessiz", label: "🔕 Sessiz" },
];

export const KIND_LABEL: Record<NotifyKind, string> = {
  genel: "Genel bildirimler ve mesajlar",
  odeme: "Ödeme geldiğinde",
  program: "Günün programı ve hatırlatmalar",
  gorev: "Görev takibi (30 dk'da bir)",
};

const DEFAULTS: Record<NotifyKind, ToneId> = { genel: "zil", odeme: "kasa", program: "dikkat", gorev: "dikkat" };

export function toneFor(kind: string): ToneId {
  const k: NotifyKind = kind === "odeme" || kind === "program" || kind === "gorev" ? kind : "genel";
  try { return (localStorage.getItem(`tone_${k}`) as ToneId) || DEFAULTS[k]; } catch { return DEFAULTS[k]; }
}
export function setTone(kind: NotifyKind, id: ToneId) { try { localStorage.setItem(`tone_${kind}`, id); } catch {} }

type Note = { f: number; t: number; d: number; type?: OscillatorType; v?: number };

function play(notes: Note[]) {
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    const t0 = ctx.currentTime + 0.02;
    for (const n of notes) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = n.type ?? "sine"; o.frequency.value = n.f;
      const v = n.v ?? 0.12, s = t0 + n.t;
      g.gain.setValueAtTime(0.0001, s);
      g.gain.exponentialRampToValueAtTime(v, s + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, s + n.d);
      o.connect(g); g.connect(ctx.destination); o.start(s); o.stop(s + n.d + 0.05);
    }
    setTimeout(() => ctx.close().catch(() => undefined), 2500);
  } catch {}
}

export function playTone(id: ToneId) {
  switch (id) {
    case "zil": return play([{ f: 1318.5, t: 0, d: 0.5 }, { f: 1046.5, t: 0.18, d: 0.7 }]);
    case "melodi": return play([{ f: 659.3, t: 0, d: 0.25 }, { f: 784, t: 0.14, d: 0.25 }, { f: 1046.5, t: 0.28, d: 0.6 }]);
    case "dikkat": return play([
      { f: 880, t: 0, d: 0.16, type: "square", v: 0.07 }, { f: 1174.7, t: 0.18, d: 0.16, type: "square", v: 0.07 },
      { f: 880, t: 0.42, d: 0.16, type: "square", v: 0.07 }, { f: 1174.7, t: 0.6, d: 0.3, type: "square", v: 0.07 },
    ]);
    case "kasa": return play([
      { f: 2093, t: 0, d: 0.08, type: "triangle", v: 0.1 }, { f: 2637, t: 0.06, d: 0.08, type: "triangle", v: 0.1 },
      { f: 3136, t: 0.2, d: 0.7, type: "sine", v: 0.12 }, { f: 4186, t: 0.2, d: 0.9, type: "sine", v: 0.06 },
    ]);
    case "bip": return play([{ f: 880, t: 0, d: 0.18, v: 0.08 }]);
    default: return;
  }
}

export const playFor = (kind: string) => playTone(toneFor(kind));
