import { timingSafeEqual } from "node:crypto";
import kitap from "@/data/twin/kitap.json";

// Dijital ikiz beynine veri aktarımı: Supabase (pg_net) bu adresten JSON'u çeker.
// Gizli başlık olmadan erişilemez; herkese açık değildir.
const DATA: Record<string, unknown> = { kitap };

export async function GET(req: Request, { params }: { params: Promise<{ name: string }> }) {
  const want = process.env.TWIN_DATA_TOKEN ?? "";
  const got = req.headers.get("x-twin-token") ?? "";
  const ok = want.length > 20 && got.length === want.length && timingSafeEqual(Buffer.from(got), Buffer.from(want));
  if (!ok) return new Response("Not found", { status: 404 });
  const { name } = await params;
  const data = DATA[name];
  if (!data) return new Response("Not found", { status: 404 });
  return Response.json(data, { headers: { "cache-control": "no-store" } });
}
