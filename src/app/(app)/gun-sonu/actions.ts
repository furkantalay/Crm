"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

type S = { ok?: string; error?: string } | null;
const num = (v: FormDataEntryValue | null) => Number(String(v ?? "").replace(/\./g, "").replace(",", "."));

export async function saveSpend(_: S, f: FormData): Promise<S> {
  const me = await requireRole(["admin"]);
  const day = String(f.get("day") ?? ""), amount = num(f.get("amount"));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(amount) || amount < 0) return { error: "Tarih ve tutar girin." };
  const supabase = await createClient();
  const { error } = await supabase.from("ad_spend_daily").upsert({ company_id: me.company_id, day, amount, source: "elle", updated_at: new Date().toISOString() });
  if (error) return { error: "Kaydedilemedi: " + error.message };
  revalidatePath("/gun-sonu");
  return { ok: "Reklam harcaması kaydedildi." };
}

export async function saveFixedCost(_: S, f: FormData): Promise<S> {
  const me = await requireRole(["admin"]);
  const v = num(f.get("monthly_fixed_cost"));
  const supabase = await createClient();
  const { data: co } = await supabase.from("companies").select("settings").eq("id", me.company_id).single();
  const settings = { ...(co?.settings ?? {}), monthly_fixed_cost: Number.isFinite(v) && v > 0 ? Math.round(v) : 0 };
  const { error } = await supabase.from("companies").update({ settings }).eq("id", me.company_id);
  if (error) return { error: "Kaydedilemedi: " + error.message };
  revalidatePath("/gun-sonu");
  return { ok: "Kaydedildi. Gün sonu raporunda günlük payı gider olarak düşülür." };
}
