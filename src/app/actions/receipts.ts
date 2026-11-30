"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

type State = { ok?: string; error?: string } | null;

/** Dekont uyuşmazlığını yoksay / geri al (yalnız admin ve yönetici; yetki veritabanında da kontrol edilir). */
export async function ignoreReceipt(_s: State, f: FormData): Promise<State> {
  const id = Number(f.get("id"));
  const undo = f.get("undo") === "1";
  const note = String(f.get("note") ?? "").slice(0, 300);
  if (!id) return { error: "Dekont bulunamadı." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("receipt_ignore", { p_id: id, p_note: note || null, p_undo: undo });
  if (error) {
    if (error.message.includes("YETKI")) return { error: "Bu işlem için yetkiniz yok." };
    if (error.message.includes("DURUM")) return { error: "Bu dekontta yoksayılacak bir uyarı yok." };
    return { error: error.message };
  }
  revalidatePath("/dekontlar");
  const cid = f.get("customer_id");
  if (cid) revalidatePath(`/datalar/${cid}`);
  return { ok: undo ? "Uyarı geri açıldı." : "Yoksayıldı." };
}
