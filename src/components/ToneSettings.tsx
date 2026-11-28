"use client";

import { useEffect, useState } from "react";
import { KIND_LABEL, TONES, playTone, setTone, toneFor, type NotifyKind, type ToneId } from "@/lib/tones";

const KINDS: NotifyKind[] = ["odeme", "program", "gorev", "genel"];

/** Bildirim sesi seçimi (bu cihaz için). Seçilen ton CRM açıkken çalar. */
export default function ToneSettings() {
  const [sel, setSel] = useState<Record<NotifyKind, ToneId> | null>(null);
  useEffect(() => { setSel({ odeme: toneFor("odeme"), program: toneFor("program"), gorev: toneFor("gorev"), genel: toneFor("genel") }); }, []);
  if (!sel) return null;
  const choose = (k: NotifyKind, id: ToneId) => { setTone(k, id); setSel({ ...sel, [k]: id }); playTone(id); };

  return (
    <div className="card space-y-3">
      <div>
        <h2 className="text-lg font-semibold">🔊 Bildirim sesleri</h2>
        <p className="text-sm text-slate-600">Bu cihazda CRM açıkken çalar. Telefon kilitliyken telefonun kendi bildirim sesi çalar.</p>
      </div>
      {KINDS.map((k) => (
        <div key={k}>
          <div className="mb-1 text-sm font-medium">{KIND_LABEL[k]}</div>
          <div className="flex flex-wrap gap-2">
            {TONES.map((t) => (
              <button key={t.id} type="button" onClick={() => choose(k, t.id)}
                      className={`rounded-full px-3 py-1 text-sm ring-1 ${sel[k] === t.id ? "bg-slate-900 text-white ring-slate-900" : "bg-white text-slate-700 ring-slate-200 hover:bg-slate-50"}`}>
                {t.label}{sel[k] === t.id && " ✓"}
              </button>
            ))}
          </div>
        </div>
      ))}
      <p className="text-xs text-slate-400">Bir tona basınca dinletilir ve seçilir.</p>
    </div>
  );
}
