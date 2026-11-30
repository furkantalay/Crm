/** Bildirim sesleri: dosya gerektirmeden tarayıcıda sentezlenir (WebAudio). */
export type ToneId = "alarm" | "zil" | "melodi" | "dikkat" | "kasa" | "fanfar" | "bip" | "sessiz";
export type NotifyKind = "genel" | "odeme" | "program" | "gorev" | "kutlama" | "satis_duyuru";
export type Volume = "normal" | "yuksek" | "cok";

export const TONES: { id: ToneId; label: string }[] = [
  { id: "alarm", label: "🚨 Alarm" },
  { id: "dikkat", label: "📣 Dikkat" },
  { id: "zil", label: "🔔 Zil" },
  { id: "melodi", label: "🎵 Melodi" },
  { id: "kasa", label: "💰 Kasa" },
  { id: "fanfar", label: "🎺 Fanfar" },
  { id: "bip", label: "· Kısa bip" },
  { id: "sessiz", label: "🔕 Sessiz" },
];

export const KIND_LABEL: Record<NotifyKind, string> = {
  genel: "Genel bildirimler ve mesajlar",
  odeme: "Ödeme geldiğinde",
  program: "Günün programı ve hatırlatmalar",
  gorev: "Görev takibi",
  kutlama: "Satış yaptığımda (kutlama)",
  satis_duyuru: "Ekipten biri satış yapınca / beni tebrik edince",
};

const DEFAULTS: Record<NotifyKind, ToneId> = { genel: "zil", odeme: "kasa", program: "alarm", gorev: "alarm", kutlama: "fanfar", satis_duyuru: "fanfar" };
const GAIN: Record<Volume, number> = { normal: 1.5, yuksek: 3, cok: 5 };

const kindOf = (kind: string): NotifyKind =>
  kind === "odeme" || kind === "program" || kind === "gorev" || kind === "kutlama" || kind === "satis_duyuru" ? kind : kind === "tebrik" ? "satis_duyuru" : "genel";

export function toneFor(kind: string): ToneId {
  const k = kindOf(kind);
  try { return (localStorage.getItem(`tone2_${k}`) as ToneId) || DEFAULTS[k]; } catch { return DEFAULTS[k]; }
}
export function setTone(kind: NotifyKind, id: ToneId) { try { localStorage.setItem(`tone2_${kind}`, id); } catch {} }
export function volume(): Volume { try { return (localStorage.getItem("tone_volume") as Volume) || "yuksek"; } catch { return "yuksek"; } }
export function setVolume(v: Volume) { try { localStorage.setItem("tone_volume", v); } catch {} }

type Note = { f: number; t: number; d: number; type?: OscillatorType; v?: number };

// Tek, paylaşılan ses bağlamı. Tarayıcılar ilk dokunuştan önce sesi kapalı tutar; ilk tıklamada açılır.
let ctx: AudioContext | null = null;
let out: AudioNode | null = null;
function audio() {
  if (typeof window === "undefined") return null;
  if (!ctx) {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return null;
    ctx = new Ctx();
    // Kompresör: yüksek seste cızırtı olmadan daha gür duyulsun
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18; comp.knee.value = 12; comp.ratio.value = 6; comp.attack.value = 0.003; comp.release.value = 0.2;
    comp.connect(ctx.destination);
    out = comp;
  }
  if (ctx.state === "suspended") ctx.resume().catch(() => undefined);
  return ctx;
}
export function unlockAudio() {
  const c = audio();
  if (!c || !out) return;
  // sessiz kısa bir ses: iOS/Safari'de bağlamı kalıcı açar
  const o = c.createOscillator(), g = c.createGain();
  g.gain.value = 0.0001; o.connect(g); g.connect(out); o.start(); o.stop(c.currentTime + 0.02);
}

function play(notes: Note[], repeat = 1, boost = 1) {
  const c = audio();
  if (!c || !out) return;
  const mul = GAIN[volume()] * boost;
  const len = Math.max(...notes.map((n) => n.t + n.d)) + 0.12;
  for (let r = 0; r < repeat; r++) {
    const t0 = c.currentTime + 0.02 + r * len;
    for (const n of notes) {
      const o = c.createOscillator(), g = c.createGain();
      o.type = n.type ?? "sine"; o.frequency.value = n.f;
      const v = Math.min(0.9, (n.v ?? 0.12) * mul), s = t0 + n.t;
      g.gain.setValueAtTime(0.0001, s);
      g.gain.exponentialRampToValueAtTime(v, s + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, s + n.d);
      o.connect(g); g.connect(out); o.start(s); o.stop(s + n.d + 0.05);
    }
  }
}

export function playTone(id: ToneId, repeat = 1, boost = 1) {
  switch (id) {
    case "alarm": return play([
      { f: 988, t: 0, d: 0.14, type: "square", v: 0.1 }, { f: 1319, t: 0.15, d: 0.14, type: "square", v: 0.1 },
      { f: 988, t: 0.3, d: 0.14, type: "square", v: 0.1 }, { f: 1319, t: 0.45, d: 0.14, type: "square", v: 0.1 },
      { f: 988, t: 0.6, d: 0.14, type: "square", v: 0.1 }, { f: 1568, t: 0.75, d: 0.35, type: "square", v: 0.1 },
    ], repeat, boost);
    case "zil": return play([{ f: 1318.5, t: 0, d: 0.5, v: 0.16 }, { f: 1046.5, t: 0.18, d: 0.7, v: 0.16 }], repeat, boost);
    case "melodi": return play([{ f: 659.3, t: 0, d: 0.25, v: 0.16 }, { f: 784, t: 0.14, d: 0.25, v: 0.16 }, { f: 1046.5, t: 0.28, d: 0.6, v: 0.16 }], repeat, boost);
    case "dikkat": return play([
      { f: 880, t: 0, d: 0.16, type: "square", v: 0.09 }, { f: 1174.7, t: 0.18, d: 0.16, type: "square", v: 0.09 },
      { f: 880, t: 0.42, d: 0.16, type: "square", v: 0.09 }, { f: 1174.7, t: 0.6, d: 0.3, type: "square", v: 0.09 },
    ], repeat, boost);
    case "kasa": return play([
      { f: 2093, t: 0, d: 0.08, type: "triangle", v: 0.14 }, { f: 2637, t: 0.06, d: 0.08, type: "triangle", v: 0.14 },
      { f: 3136, t: 0.2, d: 0.7, type: "sine", v: 0.16 }, { f: 4186, t: 0.2, d: 0.9, type: "sine", v: 0.08 },
    ], repeat, boost);
    case "fanfar": return play([
      { f: 523.3, t: 0, d: 0.18, type: "sawtooth", v: 0.07 }, { f: 659.3, t: 0.16, d: 0.18, type: "sawtooth", v: 0.07 },
      { f: 784, t: 0.32, d: 0.18, type: "sawtooth", v: 0.07 }, { f: 1046.5, t: 0.5, d: 0.5, type: "sawtooth", v: 0.08 },
      { f: 784, t: 0.9, d: 0.16, type: "sawtooth", v: 0.07 }, { f: 1046.5, t: 1.06, d: 0.9, type: "sawtooth", v: 0.09 },
      { f: 1318.5, t: 1.06, d: 0.9, type: "triangle", v: 0.08 }, { f: 1568, t: 1.06, d: 0.9, type: "sine", v: 0.06 },
    ], repeat, boost);
    case "bip": return play([{ f: 880, t: 0, d: 0.18, v: 0.12 }], repeat, boost);
    default: return;
  }
}

/** Önemli bildirimler (görev, program, ödeme) iki kez çalar. */
export const playFor = (kind: string) => {
  const k = kindOf(kind);
  if (kind === "satis_duyuru" || kind === "ekip_hedef" || kind === "mvp") return playTone(toneFor("satis_duyuru"), 2, 1.8); // ekip kutlaması: yüksek ve iki kez
  playTone(toneFor(k), k === "gorev" || k === "program" ? 2 : 1);
};
