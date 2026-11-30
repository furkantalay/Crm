"use server";

import { revalidatePath } from "next/cache";
import { getMe } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export async function ackBrief(f: FormData) {
  await getMe();
  const supabase = await createClient();
  await supabase.rpc("ack_morning_brief", { p_id: Number(f.get("id")) });
  revalidatePath("/", "layout");
}

/** Sabah listesinden tek tıkla tikle (görevi veren kişiye teyit bildirimi gider). */
export async function tickTask(f: FormData) {
  await getMe();
  const supabase = await createClient();
  await supabase.rpc("task_set_status", { p_id: Number(f.get("id")), p_status: "yapildi", p_note: null });
  revalidatePath("/", "layout");
}

export async function confirmFromBrief(f: FormData) {
  await getMe();
  const supabase = await createClient();
  await supabase.rpc("task_confirm", { p_id: Number(f.get("id")), p_ok: f.get("ok") === "1", p_note: null });
  revalidatePath("/", "layout");
}
