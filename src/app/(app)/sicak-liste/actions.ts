"use server";

import { revalidatePath } from "next/cache";
import { getMe } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formStr } from "@/lib/data";

type S = { ok?: string; error?: string } | null;

export async function actOffer(_: S, f: FormData): Promise<S> {
  await getMe();
  const id = Number(f.get("id"));
  const action = formStr(f, "action");
  if (!id || !action) return { error: "Bir sonuç seçin." };
  const cb = formStr(f, "callback");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("upsell_act", {
    p_id: id, p_action: action, p_note: formStr(f, "note")?.slice(0, 1000) ?? null, p_callback: cb || null,
  });
  if (error) return { error: error.message };
  revalidatePath("/sicak-liste");
  return { ok: String(data ?? "Kaydedildi.") };
}
