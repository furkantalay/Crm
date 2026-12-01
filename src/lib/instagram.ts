/** "@ayse.butik", "instagram.com/ayse.butik?igsh=..", "Ayse.Butik" -> "ayse.butik" (geçersizse null). Veritabanındaki ig_handle ile aynı kural. */
export function igHandle(v: string | null | undefined): string | null {
  let t = (v ?? "").trim();
  if (!t) return null;
  const url = t.match(/instagram\.com\/([A-Za-z0-9._]{1,30})/i);
  const at = t.match(/@([A-Za-z0-9._]{2,30})/);
  if (url) t = url[1]; else if (at) t = at[1];
  t = t.trim().replace(/^\.+|\.+$/g, "").toLowerCase();
  if (!/^[a-z0-9._]{2,30}$/.test(t)) return null;
  if (/^(yok|hayir|none|null|instagram|www|http|https|p|reel|stories)$/.test(t) || /^[0-9.]+$/.test(t)) return null;
  if (/(gmail|hotmail|outlook|yahoo|icloud)/.test(t) || /\.(com|net|org|co|tr)$/.test(t)) return null;
  return t;
}
export const igUrl = (h: string) => `https://www.instagram.com/${h}/`;
