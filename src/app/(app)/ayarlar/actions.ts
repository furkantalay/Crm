"use server";

import { revalidatePath } from "next/cache";
import { PERMS, requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formNum, formStr } from "@/lib/data";

type S = { ok?: string; error?: string } | null;

export async function saveCompany(_: S, f: FormData): Promise<S> {
  const me = await requireRole(["admin"]);
  const supabase = await createClient();
  const minutes = formNum(f, "default_logout_minutes");
  const { error } = await supabase.from("companies").update({
    name: formStr(f, "name") ?? undefined,
    default_logout_minutes: minutes && minutes > 0 ? Math.round(minutes) : 30,
  }).eq("id", me.company_id);
  if (error) return { error: "Kaydedilemedi: " + error.message };
  revalidatePath("/ayarlar");
  return { ok: "Kaydedildi." };
}

export async function addLookup(_: S, f: FormData): Promise<S> {
  const me = await requireRole(["admin", "yonetici"]);
  const supabase = await createClient();
  const label = formStr(f, "label");
  const category = formStr(f, "category");
  if (!label || !category) return { error: "Değer yazın." };
  const { data: last } = await supabase.from("lookups").select("sort_order").eq("category", category)
    .order("sort_order", { ascending: false }).limit(1).maybeSingle();
  const { error } = await supabase.from("lookups").insert({
    company_id: me.company_id, category, label, sort_order: (last?.sort_order ?? 0) + 1,
    is_won: category === "contact_status" && f.get("is_won") === "1",
  });
  if (error) return { error: error.code === "23505" ? "Bu değer zaten var." : "Eklenemedi: " + error.message };
  revalidatePath("/ayarlar");
  return { ok: "Eklendi." };
}

export async function updateLookup(_: S, f: FormData): Promise<S> {
  await requireRole(["admin", "yonetici"]);
  const supabase = await createClient();
  const { error } = await supabase.from("lookups").update({
    label: formStr(f, "label") ?? undefined,
    sort_order: formNum(f, "sort_order") ?? 0,
    is_active: f.get("is_active") === "1",
  }).eq("id", String(f.get("id")));
  if (error) return { error: "Kaydedilemedi: " + error.message };
  revalidatePath("/ayarlar");
  return { ok: "Kaydedildi." };
}

export async function saveManagerPerms(_: S, f: FormData): Promise<S> {
  const me = await requireRole(["admin"]);
  const supabase = await createClient();
  const { data: co } = await supabase.from("companies").select("settings").eq("id", me.company_id).single();
  const manager_can = Object.fromEntries(PERMS.map((p) => [p.key, f.get(p.key) === "1"]));
  const settings = { ...(co?.settings ?? {}), manager_can };
  const { error } = await supabase.from("companies").update({ settings }).eq("id", me.company_id);
  if (error) return { error: "Kaydedilemedi: " + error.message };
  revalidatePath("/", "layout");
  return { ok: "Kaydedildi. Yöneticinin ekranı bir sonraki sayfa açılışında güncellenir." };
}

export async function saveTarget(_: S, f: FormData): Promise<S> {
  const me = await requireRole(["admin"]);
  const supabase = await createClient();
  const v = Number(String(f.get("monthly_target") ?? "").replace(/\./g, "").replace(",", "."));
  const { data: co } = await supabase.from("companies").select("settings").eq("id", me.company_id).single();
  const settings = { ...(co?.settings ?? {}), monthly_target: Number.isFinite(v) && v > 0 ? Math.round(v) : 0 };
  const { error } = await supabase.from("companies").update({ settings }).eq("id", me.company_id);
  if (error) return { error: "Kaydedilemedi: " + error.message };
  revalidatePath("/ayarlar");
  return { ok: "Kaydedildi." };
}

export async function saveCoachVoice(_: S, f: FormData): Promise<S> {
  const me = await requireRole(["admin"]);
  const supabase = await createClient();
  const voice = String(f.get("coach_voice") ?? "").slice(0, 6000).trim();
  const { data: co } = await supabase.from("companies").select("settings").eq("id", me.company_id).single();
  const settings = { ...(co?.settings ?? {}), coach_voice: voice };
  const { error } = await supabase.from("companies").update({ settings }).eq("id", me.company_id);
  if (error) return { error: "Kaydedilemedi: " + error.message };
  revalidatePath("/ayarlar");
  return { ok: "Kaydedildi. Satış koçu bir sonraki öneriden itibaren bu dili kullanır." };
}

export async function saveReceiptAccounts(_: S, f: FormData): Promise<S> {
  const me = await requireRole(["admin"]);
  const supabase = await createClient();
  const keys = f.getAll("key").map(String);
  const accounts = keys.map((key, i) => ({
    key,
    name: String(f.getAll("name")[i] ?? "").trim().slice(0, 120),
    match: String(f.getAll("match")[i] ?? "").trim().toLocaleLowerCase("tr").slice(0, 40),
    bank: String(f.getAll("bank")[i] ?? "").trim().slice(0, 80),
    iban_last4: String(f.getAll("iban_last4")[i] ?? "").replace(/\D/g, "").slice(-4),
  })).filter((a) => a.name);
  const { data: co } = await supabase.from("companies").select("settings").eq("id", me.company_id).single();
  const settings = { ...(co?.settings ?? {}), receipt_accounts: accounts };
  const { error } = await supabase.from("companies").update({ settings }).eq("id", me.company_id);
  if (error) return { error: "Kaydedilemedi: " + error.message };
  revalidatePath("/", "layout");
  return { ok: "Kaydedildi. Dekont yüklerken bu hesaplar seçilecek." };
}

export async function saveMinPrices(_: S, f: FormData): Promise<S> {
  await requireRole(["admin"]);
  const supabase = await createClient();
  const ids = f.getAll("pid").map(String);
  const mins = f.getAll("min").map((v) => String(v).replace(/\./g, "").replace(",", ".").trim());
  for (let i = 0; i < ids.length; i++) {
    const n = mins[i] ? Number(mins[i]) : null;
    if (n != null && (!Number.isFinite(n) || n < 0)) return { error: `Geçersiz tutar: ${mins[i]}` };
    const { error } = await supabase.from("products").update({ min_price: n }).eq("id", ids[i]);
    if (error) return { error: "Kaydedilemedi: " + error.message };
  }
  revalidatePath("/ayarlar");
  return { ok: "Alt tutarlar kaydedildi." };
}

/** Aylık ekip hedefi (companies.settings.team_goals["YYYY-MM"]). */
export async function saveTeamGoal(_: S, f: FormData): Promise<S> {
  const me = await requireRole(["admin"]);
  const month = String(f.get("month") ?? "");
  const amount = formNum(f, "amount");
  if (!/^\d{4}-\d{2}$/.test(month)) return { error: "Ay seçin." };
  const supabase = await createClient();
  const { data: co } = await supabase.from("companies").select("settings").eq("id", me.company_id).single();
  const settings = (co?.settings ?? {}) as Record<string, unknown>;
  const goals = { ...((settings.team_goals ?? {}) as Record<string, number>) };
  if (amount && amount > 0) goals[month] = Math.round(amount); else delete goals[month];
  const { error } = await supabase.from("companies").update({ settings: { ...settings, team_goals: goals } }).eq("id", me.company_id);
  if (error) return { error: "Kaydedilemedi: " + error.message };
  revalidatePath("/ayarlar"); revalidatePath("/");
  return { ok: amount ? "Hedef kaydedildi 🎯" : "Hedef kaldırıldı." };
}

/** Satışçıların kişisel aylık hedefleri. Boş bırakılan satışçının o ayki hedefi silinir. */
export async function saveSellerGoals(_: S, f: FormData): Promise<S> {
  const me = await requireRole(["admin", "yonetici"]);
  const month = String(f.get("month") ?? "");
  if (!/^\d{4}-\d{2}$/.test(month)) return { error: "Ay seçin." };
  const supabase = await createClient();
  const ups: { company_id: string; user_id: string; month: string; amount: number }[] = [];
  const dels: string[] = [];
  for (const [k, v] of f.entries()) {
    if (!k.startsWith("g_")) continue;
    const uid = k.slice(2);
    const n = Number(String(v).replace(/\./g, "").replace(",", "."));
    if (Number.isFinite(n) && n > 0) ups.push({ company_id: me.company_id, user_id: uid, month: `${month}-01`, amount: Math.round(n) });
    else dels.push(uid);
  }
  if (ups.length) {
    const { error } = await supabase.from("seller_goals").upsert(ups, { onConflict: "user_id,month" });
    if (error) return { error: "Kaydedilemedi: " + error.message };
  }
  if (dels.length) await supabase.from("seller_goals").delete().eq("month", `${month}-01`).in("user_id", dels);
  revalidatePath("/ayarlar"); revalidatePath("/");
  return { ok: "Kişisel hedefler kaydedildi ⭐" };
}
