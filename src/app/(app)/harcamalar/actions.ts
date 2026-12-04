"use server";

import { revalidatePath } from "next/cache";
import { requireExpenses, requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formNum, formStr } from "@/lib/data";
import { todayIst } from "@/lib/format";

type S = { ok?: string; error?: string } | null;

export async function addExpense(_: S, f: FormData): Promise<S> {
  const me = await requireExpenses();
  const kind = f.get("kind") === "gelir" ? "gelir" : "gider";
  const amount = formNum(f, "amount");
  const description = formStr(f, "description");
  const day = formStr(f, "spent_on") ?? todayIst();
  if (!amount || amount <= 0) return { error: "Tutarı yazın." };
  if (!description) return { error: "Açıklamayı yazın." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return { error: "Tarih geçersiz." };
  const pm = formStr(f, "payment_method");
  const payment_method = pm && ["nakit", "kart", "havale", "diger"].includes(pm) ? pm : null;
  if (kind === "gider" && !payment_method) return { error: "Ödeme yöntemini seçin (nakit / kart / havale)." };
  const card_name = payment_method === "kart" ? (formStr(f, "card_name")?.slice(0, 80) ?? null) : null;
  if (payment_method === "kart" && !card_name) return { error: "Hangi kartla ödendiğini yazın." };
  const cat = formStr(f, "category");
  const category = cat && ["genel", "prim", "maas", "kira_fatura", "reklam", "mutfak", "diger"].includes(cat) ? cat : null;
  const supabase = await createClient();
  const { error } = await supabase.from("company_expenses").insert({
    company_id: me.company_id, kind, amount, description, spent_on: day, created_by: me.id,
    payment_method, card_name, category: kind === "gider" ? category : null,
  });
  if (error) return { error: error.message };
  revalidatePath("/harcamalar");
  return { ok: kind === "gelir" ? "Gelen para kaydedildi." : "Harcama kaydedildi." };
}

export async function removeExpense(_: S, f: FormData): Promise<S> {
  await requireExpenses();
  const supabase = await createClient();
  const { data, error } = await supabase.from("company_expenses").update({ is_active: false })
    .eq("id", Number(f.get("id"))).eq("is_active", true).select("id");
  if (error) return { error: error.message };
  if (!data?.length) return { error: "Yalnız kendi girdiğiniz kaydı silebilirsiniz." };
  revalidatePath("/harcamalar");
  return { ok: "Silindi." };
}

export async function setExpenseAccess(_: S, f: FormData): Promise<S> {
  const me = await requireRole(["admin"]);
  const userId = formStr(f, "user_id");
  if (!userId) return { error: "Kişi seçin." };
  const supabase = await createClient();
  const { error } = f.get("op") === "remove"
    ? await supabase.from("expense_access").delete().eq("company_id", me.company_id).eq("user_id", userId)
    : await supabase.from("expense_access").upsert({ company_id: me.company_id, user_id: userId, added_by: me.id }, { onConflict: "user_id" });
  if (error) return { error: error.message };
  revalidatePath("/harcamalar");
  return { ok: "Güncellendi." };
}
