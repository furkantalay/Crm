export const BADGE: Record<string, { icon: string; label: string }> = {
  ilk_satis: { icon: "☀️", label: "Günün ilk satışı" },
  seri: { icon: "🔥", label: "Üst üste satış" },
  liste_fiyati: { icon: "💎", label: "Liste fiyatından sattı" },
  haftanin_yildizi: { icon: "🏆", label: "Haftanın yıldızı" },
};
export const MVP_LABEL: Record<string, string> = {
  ciro: "💰 En çok ciro", arama: "📞 En çok arama", konusma: "🗣️ En uzun konuşma",
  memnuniyet: "💚 En çok memnuniyet araması", soguk: "🧊 En çok soğuk satış",
};
export const badgeText = (raw: string) => {
  const [k, note] = raw.split(":");
  const b = BADGE[k];
  if (!b) return raw;
  return k === "seri" && note ? `${b.icon} ${note} gün seri` : `${b.icon} ${b.label}`;
};
export const firstName = (n: string) => n.split(" ")[0].toLocaleLowerCase("tr-TR").replace(/^./, (c) => c.toLocaleUpperCase("tr-TR"));
