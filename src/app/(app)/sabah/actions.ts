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
