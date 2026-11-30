/* eslint-disable @next/next/no-img-element */
const PALETTE = ["#f43f5e", "#f59e0b", "#10b981", "#3b82f6", "#a855f7", "#ec4899", "#14b8a6", "#f97316"];
const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);

/** Profil fotoğrafı ya da baş harf + kişinin rengi. */
export default function Avatar({ name, url, color, size = 36 }: { name: string; url?: string | null; color?: string | null; size?: number }) {
  const bg = color || PALETTE[hash(name) % PALETTE.length];
  const style = { width: size, height: size, boxShadow: `0 0 0 2px ${bg}` };
  if (url) return <img src={url} alt={name} style={style} className="inline-block shrink-0 rounded-full object-cover" />;
  const initials = name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toLocaleUpperCase("tr-TR")).join("");
  return (
    <span style={{ ...style, background: bg, fontSize: size * 0.4 }}
      className="inline-flex shrink-0 items-center justify-center rounded-full font-bold text-white">{initials}</span>
  );
}
