"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

type S = { ok?: string; error?: string } | null;

const str = (f: FormData, k: string) => (String(f.get(k) ?? "").trim() || null);

export async function distributePool(_: S, f: FormData): Promise<S> {
  await requireRole(["admin", "yonetici", "dataci", "analist"]);
  const supabase = await createClient();
  const prevMode = f.get("mode") === "prev";
  const sellers = f.getAll("seller").map(String).filter(Boolean);
  if (!prevMode && !sellers.length) return { error: "En az bir satışçı seçin." };
  let ids = f.getAll("id").map(Number).filter((n) => n > 0);
  if (!ids.length) {
    const count = Math.min(Math.max(Number(f.get("count")) || 0, 0), 2000);
    if (!count) return { error: "Listeden kişi seçin ya da kaç data dağıtılacağını yazın." };
    const { data, error } = await supabase.rpc("havuz_list", {
      p_source: str(f, "kaynak"), p_owner: str(f, "onceki"), p_type: str(f, "tip"),
      p_from: str(f, "bas"), p_to: str(f, "bit"), p_q: str(f, "q"), p_order: str(f, "sira") ?? "yeni",
      p_limit: count, p_offset: 0,
    });
    if (error) return { error: error.message };
    ids = ((data ?? []) as { id: number }[]).map((r) => r.id);
  }
  if (!ids.length) return { error: "Bu filtreye uyan data yok." };
  if (prevMode) {
    const { data: rp, error: pe } = await supabase.rpc("havuz_return_prev", { p_ids: ids });
    if (pe) return { error: pe.message };
    const x = rp as { atanan: number; atlanan: number };
    revalidatePath("/havuz");
    return { ok: `${x.atanan} data daha önce görüşen satışçısına geri verildi.${x.atlanan ? ` ${x.atlanan} kişinin aktif bir önceki satışçısı yok, atlandı.` : ""}` };
  }
  const { data: res, error } = await supabase.rpc("havuz_assign", { p_ids: ids, p_sellers: sellers });
  if (error) return { error: error.message };
  const r = res as { atanan: number; atlanan: number; dagilim: Record<string, number> };
  revalidatePath("/havuz");
  const dist = Object.entries(r.dagilim ?? {}).map(([k, v]) => `${k} ${v}`).join(", ");
  return { ok: `${r.atanan} data dağıtıldı${dist ? `: ${dist}` : ""}.${r.atlanan ? ` ${r.atlanan} kişi bu arada başkasına atanmış ya da satın almış, atlandı.` : ""}` };
}
