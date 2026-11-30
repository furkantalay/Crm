"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { getMe } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

type S = { ok?: string; error?: string } | null;
const TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

export async function saveLook(_: S, f: FormData): Promise<S> {
  const me = await getMe();
  const supabase = await createClient();
  const file = f.get("photo") as File | null;
  const color = String(f.get("color") ?? "") || null;
  let url: string | null = null;
  if (file && file.size) {
    const ext = TYPES[file.type];
    if (!ext) return { error: "Yalnız JPG, PNG ya da WEBP yükleyin (iPhone fotoğrafıysa ekran görüntüsü alıp onu yükleyin)." };
    if (file.size > 3 * 1024 * 1024) return { error: "Fotoğraf 3 MB'tan küçük olmalı." };
    const path = `${me.id}/${randomUUID()}.${ext}`;
    const { error: ue } = await supabase.storage.from("avatars").upload(path, Buffer.from(await file.arrayBuffer()), { contentType: file.type });
    if (ue) return { error: "Yüklenemedi: " + ue.message };
    url = supabase.storage.from("avatars").getPublicUrl(path).data.publicUrl;
  }
  const { error } = await supabase.rpc("set_my_look", { p_avatar: url, p_color: color, p_clear: f.get("clear") === "1" });
  if (error) return { error: "Kaydedilemedi." };
  revalidatePath("/profil"); revalidatePath("/satis-duvari"); revalidatePath("/");
  return { ok: "Kaydedildi ✨" };
}
