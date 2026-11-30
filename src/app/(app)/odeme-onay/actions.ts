"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formStr } from "@/lib/data";

type S = { ok?: string; error?: string } | null;

export async function decideLinkRequest(_: S, f: FormData): Promise<S> {
  const me = await requireRole(["admin", "yonetici"]);
  const supabase = await createClient();
  const id = Number(f.get("id"));
  const ok = f.get("ok") === "1";
  const { data: r } = await supabase.from("payment_link_requests").select("*").eq("id", id).maybeSingle();
  if (!r || r.status !== "bekliyor") return { error: "İstek bulunamadı ya da zaten karara bağlandı." };
  if (!ok) {
    const { error } = await supabase.from("payment_link_requests").update({
      status: "reddedildi", decided_by: me.id, decided_at: new Date().toISOString(), decision_note: formStr(f, "note"),
    }).eq("id", id);
    if (error) return { error: error.message };
    revalidatePath("/odeme-onay");
    return { ok: "Satışçıya bildirildi." };
  }
  const { data, error } = await supabase.functions.invoke(r.provider === "stripe" ? "stripe-link" : "iyzico-link", {
    body: { action: "create", customer_id: r.customer_id, amount: Number(r.amount), currency: r.currency, product_ids: r.product_ids, description: r.description },
  });
  if (error || !data?.url) {
    let msg = "Bağlantı oluşturulamadı.";
    try { const b = await (error as { context?: Response })?.context?.json(); if (b?.error) msg = b.error; } catch {}
    return { error: msg };
  }
  const { data: link } = await supabase.from("payment_links").select("id").eq("customer_id", r.customer_id).eq("url", data.url).maybeSingle();
  const { error: ue } = await supabase.from("payment_link_requests").update({
    status: "onaylandi", decided_by: me.id, decided_at: new Date().toISOString(), decision_note: formStr(f, "note"), link_id: link?.id ?? null,
  }).eq("id", id);
  if (ue) return { error: ue.message };
  revalidatePath("/odeme-onay");
  revalidatePath(`/datalar/${r.customer_id}`);
  return { ok: "Onaylandı; bağlantı müşteri sayfasında, satışçıya bildirim gitti." };
}
