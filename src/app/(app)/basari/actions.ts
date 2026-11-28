"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formStr } from "@/lib/data";

type S = { ok?: string; error?: string } | null;

export async function addStory(_: S, f: FormData): Promise<S> {
  const me = await requireRole(["admin", "yonetici"]);
  const student = formStr(f, "student"), story = formStr(f, "story");
  if (!student || !story) return { error: "Öğrenci ve hikâye zorunlu." };
  const supabase = await createClient();
  const { error } = await supabase.from("success_stories").insert({
    company_id: me.company_id, created_by: me.id, student: student.slice(0, 120), story: story.slice(0, 2000),
    sector: formStr(f, "sector")?.slice(0, 120) ?? null, city: formStr(f, "city")?.slice(0, 60) ?? null, result: formStr(f, "result")?.slice(0, 300) ?? null,
  });
  if (error) return { error: "Kaydedilemedi: " + error.message };
  revalidatePath("/basari");
  return { ok: "Eklendi. Satış koçu bu hikâyeyi benzer sektör ve şehirdeki kişilerde kullanacak." };
}

export async function toggleStory(_: S, f: FormData): Promise<S> {
  await requireRole(["admin", "yonetici"]);
  const supabase = await createClient();
  const { error } = await supabase.from("success_stories").update({ is_active: f.get("active") === "1" }).eq("id", Number(f.get("id")));
  if (error) return { error: "Kaydedilemedi: " + error.message };
  revalidatePath("/basari");
  return { ok: "Güncellendi." };
}
