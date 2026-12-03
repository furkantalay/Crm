"use client";

import { useState } from "react";

const BIZ = "1430235421898248";
const WA = "905441310806";

function Copy({ text, label }: { text: string; label?: string }) {
  const [ok, setOk] = useState(false);
  return (
    <button
      type="button"
      onClick={() => { navigator.clipboard?.writeText(text).then(() => { setOk(true); setTimeout(() => setOk(false), 1800); }).catch(() => {}); }}
      className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm active:scale-[.98]">
      {ok ? "✓ Kopyalandı" : label ?? "Kopyala"}
    </button>
  );
}

const STEPS: { title: string; body: React.ReactNode }[] = [
  {
    title: "İşletme ayarlarını açın",
    body: (
      <>
        Bilgisayardan <b>business.facebook.com/settings</b> adresine girin (telefonda Meta Business Suite uygulaması da olur,
        ama bilgisayar daha kolay). Reklam hesabınızın bağlı olduğu işletmeyi sol üstten seçin.
      </>
    ),
  },
  {
    title: "Reklam hesabınızı seçin",
    body: <>Sol menüden <b>Hesaplar → Reklam hesapları</b>’na tıklayın ve koçun inceleyeceği reklam hesabını seçin.</>,
  },
  {
    title: "“İş ortağı ata” deyin",
    body: (
      <>
        Sağ tarafta <b>İş ortakları</b> bölümünde <b>İş ortağı ata</b> (ya da “İş ortakları → Ata”) butonuna basın,
        <b> “İşletme ID’si ile”</b> seçeneğini seçin ve aşağıdaki numarayı yapıştırın:
        <div className="mt-3 flex flex-wrap items-center gap-3 rounded-2xl bg-slate-900 px-4 py-3">
          <code className="text-lg font-bold tracking-wider text-white">{BIZ}</code>
          <Copy text={BIZ} label="Numarayı kopyala" />
        </div>
        <p className="mt-2 text-sm text-slate-500">Bu numara “Dijital Bir Adam Tr” işletmesine aittir.</p>
      </>
    ),
  },
  {
    title: "Sadece “Performansı görüntüle”yi açın",
    body: (
      <>
        Yetki ekranında <b>yalnızca</b> <span className="rounded bg-emerald-100 px-1.5 py-0.5 font-semibold text-emerald-800">Performansı görüntüle</span> (rapor
        görüntüleme) seçili olsun. <b>“Kampanyaları yönet”</b> gibi diğer yetkileri <b>kapalı</b> bırakın. Sonra <b>Ata</b>’ya basın.
        <p className="mt-2 text-sm text-slate-500">Bu yetkiyle koç yalnızca rakamları görebilir; reklam açamaz, bütçe değiştiremez, para harcayamaz.</p>
      </>
    ),
  },
  {
    title: "Reklam hesabı numaranızı bize gönderin",
    body: (
      <>
        Aynı sayfada reklam hesabınızın adının altında <b>“Kimlik”</b> (ID) numarası yazar (15-16 haneli bir sayı).
        Aşağıya yazıp WhatsApp’tan gönderin; hesabınızı bağlayıp size kişisel koç linkinizi iletelim.
      </>
    ),
  },
];

export default function Guide() {
  const [id, setId] = useState("");
  const clean = id.replace(/\D/g, "");
  const msg = `Merhaba, reklam hesabımı yapay zekâ reklam koçuna bağladım (iş ortağı: ${BIZ}). Reklam hesabı numaram: ${clean}`;

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-100 to-white">
      <header className="bg-gradient-to-br from-slate-950 via-slate-900 to-indigo-950 text-white">
        <div className="mx-auto max-w-2xl px-5 pb-14 pt-6">
          <div className="text-sm font-semibold tracking-wide text-slate-300">DİJİTAL BİR ADAM</div>
          <h1 className="mt-6 text-2xl font-bold leading-tight sm:text-3xl">Reklam hesabınızı yapay zekâ koçuna 2 dakikada bağlayın</h1>
          <p className="mt-3 text-[15px] leading-relaxed text-slate-200">
            Koç, Meta reklam hesabınızı her hafta inceler; neyin iyi gittiğini, nereye dikkat etmeniz gerektiğini ve o hafta ne yapmanız gerektiğini
            Furkan Talay’ın bakış açısıyla anlatır. Sorularınızı da istediğiniz zaman sorabilirsiniz.
          </p>
          <div className="mt-5 flex flex-wrap gap-2 text-xs">
            <span className="rounded-full bg-white/10 px-3 py-1">🔒 Yalnız okuma izni</span>
            <span className="rounded-full bg-white/10 px-3 py-1">💳 Ödeme bilgilerinize erişmez</span>
            <span className="rounded-full bg-white/10 px-3 py-1">↩️ İstediğiniz an kaldırabilirsiniz</span>
          </div>
        </div>
      </header>

      <main className="mx-auto -mt-8 max-w-2xl space-y-4 px-4 pb-12">
        {STEPS.map((s, i) => (
          <section key={i} className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
            <div className="flex items-start gap-4">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-sm font-bold text-white">{i + 1}</div>
              <div className="min-w-0 flex-1">
                <h2 className="text-lg font-bold text-slate-900">{s.title}</h2>
                <div className="mt-1.5 text-[15px] leading-relaxed text-slate-700">{s.body}</div>
              </div>
            </div>
            {i === STEPS.length - 1 && (
              <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                <input value={id} onChange={(e) => setId(e.target.value)} inputMode="numeric" placeholder="Reklam hesabı numaranız"
                       className="flex-1 rounded-xl border border-slate-200 px-3 py-2.5 text-[15px] focus:border-indigo-400 focus:outline-none" />
                <a href={clean.length >= 8 ? `https://wa.me/${WA}?text=${encodeURIComponent(msg)}` : undefined}
                   target="_blank" rel="noreferrer"
                   className={`rounded-xl px-5 py-2.5 text-center text-sm font-semibold text-white ${clean.length >= 8 ? "bg-emerald-600" : "pointer-events-none bg-slate-300"}`}>
                  WhatsApp’tan gönder
                </a>
              </div>
            )}
          </section>
        ))}

        <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
          <h2 className="mb-3 text-lg font-bold text-slate-900">Sık sorulanlar</h2>
          <div className="space-y-2">
            {[
              ["Koç reklamlarımı değiştirir mi?", "Hayır. Verdiğiniz yetki yalnızca performansı görüntülemektir; koç reklam açamaz, kapatamaz, bütçeye dokunamaz. Önerileri siz uygularsınız."],
              ["Kartıma ya da ödemelerime erişir mi?", "Hayır. “Performansı görüntüle” yetkisi ödeme yöntemlerine ve faturalara erişim vermez."],
              ["Erişimi nasıl kaldırırım?", "Aynı ekranda (Reklam hesapları → İş ortakları) Dijital Bir Adam Tr’nin yanındaki “Kaldır”a basmanız yeterli. Erişim anında kapanır."],
              ["“İş ortağı ata” butonunu göremiyorum.", "Reklam hesabınız bir işletme portföyüne (Business Manager) bağlı değilse ya da o işletmede tam yetkili değilseniz bu buton çıkmaz. Bize WhatsApp’tan yazın, birlikte halledelim."],
              ["Birden fazla reklam hesabım var.", "Her hesap için 2-5. adımları tekrarlayın ve tüm numaraları gönderin."],
            ].map(([q, a]) => (
              <details key={q} className="group rounded-xl bg-slate-50 px-4 py-3">
                <summary className="cursor-pointer list-none font-medium text-slate-800">
                  <span className="mr-2 inline-block transition group-open:rotate-90">›</span>{q}
                </summary>
                <p className="mt-2 text-[15px] leading-relaxed text-slate-600">{a}</p>
              </details>
            ))}
          </div>
        </section>

        <div className="rounded-2xl bg-indigo-50 p-5 text-center ring-1 ring-indigo-100">
          <p className="text-[15px] text-slate-700">Takıldığınız bir yer olursa yazın ya da arayın:</p>
          <a href={`https://wa.me/${WA}`} target="_blank" rel="noreferrer" className="mt-2 inline-block text-lg font-bold text-indigo-700">0544 131 08 06 (WhatsApp)</a>
        </div>

        <footer className="pt-2 text-center text-xs text-slate-400">© Dijital Bir Adam · dijitalbiradam.com</footer>
      </main>
    </div>
  );
}
