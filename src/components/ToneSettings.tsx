"use client";

import { useEffect, useState } from "react";
import { KIND_LABEL, TONES, playTone, setTone, setVolume, toneFor, unlockAudio, volume, type NotifyKind, type ToneId, type Volume } from "@/lib/tones";

const KINDS: NotifyKind[] = ["gorev", "program", "odeme", "kutlama", "satis_duyuru", "genel"];

/** Bildirim sesi seçimi (bu cihaz için). Seçilen ton CRM açıkken çalar. */
export default function ToneSettings() {
  const [sel, setSel] = useState<Record<NotifyKind, ToneId> | null>(null);
  const [vol, setVol] = useState<Volume>("yuksek");
  useEffect(() => {
    setSel({ odeme: toneFor("odeme"), program: toneFor("program"), gorev: toneFor("gorev"), kutlama: toneFor("kutlama"), satis_duyuru: toneFor("satis_duyuru"), genel: toneFor("genel") });
    setVol(volume());
  }, []);
  if (!sel) return null;
  const choose = (k: NotifyKind, id: ToneId) => { unlockAudio(); setTone(k, id); setSel({ ...sel, [k]: id }); playTone(id); };
  const chooseVol = (v: Volume) => { unlockAudio(); setVolume(v); setVol(v); playTone(sel.gorev); };

  return (
    <div className="card space-y-3">
      <div>
        <h2 className="text-lg font-semibold">🔊 Bildirim sesleri</h2>
        <p className="text-sm text-slate-600">Bu cihazda CRM açıkken çalar; görev ve hatırlatmalar iki kez çalar. Telefon kilitliyken telefonun kendi bildirim sesi çalar: telefon ayarlarından CRM bildirimlerinin sesini ve &quot;Önemli&quot; bildirim iznini açın.</p>
      </div>
      <div>
        <div className="mb-1 text-sm font-medium">Ses seviyesi</div>
        <div className="flex flex-wrap gap-2">
          {([["normal", "Normal"], ["yuksek", "Yüksek"], ["cok", "Çok yüksek"]] as [Volume, string][]).map(([v, l]) => (
            <button key={v} type="button" onClick={() => chooseVol(v)}
                    className={`rounded-full px-3 py-1 text-sm ring-1 ${vol === v ? "bg-slate-900 text-white ring-slate-900" : "bg-white text-slate-700 ring-slate-200 hover:bg-slate-50"}`}>
              {l}{vol === v && " ✓"}
            </button>
          ))}
        </div>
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
