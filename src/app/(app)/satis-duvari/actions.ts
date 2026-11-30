"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

type State = { ok?: string; error?: string } | null;

export async function cheer(saleId: number, emoji: string) {
  const supabase = await createClient();
  await supabase.rpc("sale_cheer", { p_sale: saleId, p_emoji: emoji, p_message: null });
  revalidatePath("/satis-duvari");
}

export async function cheerMessage(_s: State, f: FormData): Promise<State> {
  const saleId = Number(f.get("sale_id"));
  const text = String(f.get("message") ?? "").trim().slice(0, 200);
  if (!saleId || !text) return { error: "Bir şey yazın." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("sale_cheer", { p_sale: saleId, p_emoji: null, p_message: text });
  if (error) return { error: "Gönderilemedi." };
  revalidatePath("/satis-duvari");
  return { ok: "Gönderildi 🎉" };
}
