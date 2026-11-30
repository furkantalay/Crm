"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formStr } from "@/lib/data";

type S = { ok?: string; error?: string } | null;
const money = (v: FormDataEntryValue | null) => {
  const t = String(v ?? "").trim();
  if (!t) return null;
  const n = Number(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t);
  return Number.isFinite(n) ? n : NaN;
};

export async function updateSale(_: S, f: FormData): Promise<S> {
  await requireRole(["admin", "yonetici"]);
  const supabase = await createClient();
  const id = Number(f.get("id"));
  const amount = money(f.get("amount"));
  if (amount == null || Number.isNaN(amount) || amount < 0) return { error: "Geçerli bir tutar girin." };
  const inst = String(f.get("installments") ?? "").trim();
  const { error } = await supabase.from("sales").update({
    amount, order_date: formStr(f, "order_date"),
    seller_id: formStr(f, "seller_id"), sale_source_id: formStr(f, "sale_source_id"),
    payment_method_id: formStr(f, "payment_method_id"), installments: inst ? Number(inst) || null : null,
    bank_id: formStr(f, "bank_id"), data_type_id: formStr(f, "data_type_id"),
    payer_name: formStr(f, "payer_name"), note: formStr(f, "note"),
  }).eq("id", id);
  if (error) return { error: "Kaydedilemedi: " + error.message };
  const products = f.getAll("product_ids").map(String).filter(Boolean);
  await supabase.from("sale_products").delete().eq("sale_id", id);
  if (products.length) await supabase.from("sale_products").insert(products.map((p) => ({ sale_id: id, product_id: p })));
  revalidatePath(`/satislar/${id}`); revalidatePath("/satislar"); revalidatePath(`/datalar/${f.get("customer_id")}`);
  return { ok: "Satış güncellendi; değişiklik müşterinin geçmişine yazıldı." };
}

export async function setSaleActive(_: S, f: FormData): Promise<S> {
  await requireRole(["admin", "yonetici"]);
  const supabase = await createClient();
  const id = Number(f.get("id"));
  const on = f.get("on") === "1";
  const { error } = await supabase.from("sales").update({ is_active: on }).eq("id", id);
  if (error) return { error: error.message };
  revalidatePath(`/satislar/${id}`); revalidatePath("/satislar");
  return { ok: on ? "Satış yeniden aktif." : "Satış pasife alındı." };
}
