"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formStr } from "@/lib/data";

type S = { ok?: string; error?: string } | null;
const KINDS = ["izin", "rapor", "yarim_gun", "mazeret"];

export async function addLeave(_: S, f: FormData): Promise<S> {
  const me = await requireRole(["admin", "yonetici"]);
  const user_id = formStr(f, "user_id");
  const day_from = formStr(f, "day_from");
  const day_to = formStr(f, "day_to") ?? day_from;
  const kind = formStr(f, "kind") ?? "izin";
  if (!user_id) return { error: "Kişiyi seçin." };
  if (!day_from || !/^\d{4}-\d{2}-\d{2}$/.test(day_from) || !day_to || !/^\d{4}-\d{2}-\d{2}$/.test(day_to)) return { error: "Tarihi seçin." };
  if (day_to < day_from) return { error: "Bitiş tarihi başlangıçtan önce olamaz." };
  if (!KINDS.includes(kind)) return { error: "İzin türünü seçin." };
  const supabase = await createClient();
  const { error } = await supabase.from("staff_leaves").insert({
    company_id: me.company_id, user_id, day_from, day_to, kind, note: formStr(f, "note")?.slice(0, 300) ?? null, created_by: me.id,
  });
  if (error) return { error: error.message.includes("check") ? "Tarih aralığı en fazla 60 gün olabilir." : error.message };
  revalidatePath("/izinler"); revalidatePath("/ekip"); revalidatePath("/ozet");
  return { ok: "İzin kaydedildi." };
}

export async function removeLeave(_: S, f: FormData): Promise<S> {
  await requireRole(["admin", "yonetici"]);
  const supabase = await createClient();
  const { error } = await supabase.from("staff_leaves").update({ is_active: false }).eq("id", Number(f.get("id")));
  if (error) return { error: error.message };
  revalidatePath("/izinler"); revalidatePath("/ekip"); revalidatePath("/ozet");
  return { ok: "İzin silindi." };
}
