import { NextResponse, type NextRequest } from "next/server";
import { canExpenses, getMe } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { todayIst } from "@/lib/format";

const tr = (n: number) => n.toFixed(2).replace(".", ",");
const cell = (s: string) => `"${s.replace(/"/g, '""')}"`;
const PM: Record<string, string> = { nakit: "Nakit", kart: "Kart", havale: "Havale/EFT", diger: "Diğer" };
const CAT: Record<string, string> = { genel: "Genel gider", prim: "Personel primi / ödül", maas: "Maaş / avans", kira_fatura: "Kira / fatura", reklam: "Reklam", mutfak: "Ofis mutfak", diger: "Diğer" };

export async function GET(req: NextRequest) {
  await getMe();
  if (!(await canExpenses())) return new NextResponse("Yetkiniz yok", { status: 403 });
  const p = req.nextUrl.searchParams.get("ay") ?? "";
  const ay = /^\d{4}-\d{2}$/.test(p) ? p : todayIst().slice(0, 7);
  const [y, m] = ay.split("-").map(Number);
  const next = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 7);
  const supabase = await createClient();
  const { data } = await supabase.from("company_expenses")
    .select("kind, amount, description, spent_on, payment_method, card_name, category, prim_flag, creator:profiles!created_by(full_name)")
    .eq("is_active", true).gte("spent_on", `${ay}-01`).lt("spent_on", `${next}-01`)
    .order("spent_on").order("id");
  const rows = (data ?? []) as unknown as { kind: string; amount: number; description: string; spent_on: string; payment_method: string | null; card_name: string | null; category: string | null; prim_flag: boolean; creator: { full_name: string } | null }[];
  let gider = 0, gelir = 0;
  const lines = rows.map((r) => {
    const a = Number(r.amount);
    if (r.kind === "gelir") gelir += a; else gider += a;
    return [r.spent_on.split("-").reverse().join("."), r.kind === "gelir" ? "Gelen para" : "Harcama", cell(r.description),
      r.kind === "gider" ? tr(a) : "", r.kind === "gelir" ? tr(a) : "",
      cell(r.category ? CAT[r.category] ?? "" : ""), cell(r.payment_method ? PM[r.payment_method] ?? "" : ""), cell(r.card_name ?? ""),
      r.prim_flag ? "EVET" : "", cell(r.creator?.full_name ?? "")].join(";");
  });
  const out = [
    ["Tarih", "Tür", "Açıklama", "Harcama (₺)", "Gelen (₺)", "Ne için", "Ödeme", "Kart", "Prim?", "Giren"].join(";"),
    ...lines,
    "",
    ["", "", "TOPLAM", tr(gider), tr(gelir), "", "", "", "", ""].join(";"),
    ["", "", "FARK (gelen − harcama)", "", tr(gelir - gider), "", "", "", "", ""].join(";"),
  ];
  return new NextResponse("﻿" + out.join("\r\n"), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="sirket-harcamalari-${ay}.csv"` },
  });
}
