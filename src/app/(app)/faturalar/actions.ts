"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formStr } from "@/lib/data";

type S = { ok?: string; error?: string } | null;

export async function markInvoice(_: S, f: FormData): Promise<S> {
  const me = await requireRole(["admin", "yonetici", "dataci"]);
  const supabase = await createClient();
  const status = f.get("status") === "iptal" ? "iptal" : "kesildi";
  const { error } = await supabase.from("invoice_requests").update({
    status, invoice_no: status === "kesildi" ? formStr(f, "invoice_no") : null,
    issued_by: me.id, issued_at: new Date().toISOString(),
  }).eq("id", Number(f.get("id"))).eq("status", "bekliyor");
  if (error) return { error: error.message };
  revalidatePath("/faturalar");
  return { ok: status === "kesildi" ? "Kesildi; satışçıya bildirildi." : "İptal edildi." };
}
