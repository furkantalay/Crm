import { after } from "next/server";
import { createHash, randomUUID } from "node:crypto";
import type { createClient } from "@/lib/supabase/server";
import type { Me } from "@/lib/auth";

type SB = Awaited<ReturnType<typeof createClient>>;
export type ReceiptAccount = { key: string; name: string; match?: string; bank?: string; iban_last4?: string };
export const receiptAccounts = (me: Me): ReceiptAccount[] =>
  ((me.company.settings?.receipt_accounts ?? []) as ReceiptAccount[]).filter((a) => a?.key && a?.name);
export type Receipt = {
  id: number; kind: string; sale_id: number | null; ad_client_id: number | null; period: string | null;
  declared_amount: number | null; account_key: string | null; path: string; file_name: string | null; mime: string | null; created_at: string;
  check_status: string; check_result: Record<string, unknown> | null; uploader: { full_name: string } | null;
  ignored_at?: string | null; ignore_note?: string | null; ignorer?: { full_name: string } | null;
};
export const RECEIPT_COLS = "id, kind, sale_id, ad_client_id, period, declared_amount, account_key, path, file_name, mime, created_at, check_status, check_result, ignored_at, ignore_note, uploader:profiles!payment_receipts_uploaded_by_fkey(full_name), ignorer:profiles!payment_receipts_ignored_by_fkey(full_name)";

const TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" };
const MAX = 10 * 1024 * 1024;

/** Formdan gelen dekont dosyasını gizli kovaya yükler, kaydını açar ve yapay zekâ kontrolünü arka planda başlatır. */
export async function uploadReceipt(supabase: SB, me: Me, o: {
  kind: "satis" | "reklam"; file: File; customerId?: number; saleId?: number | null;
  adClientId?: number; period?: string | null; declared?: number | null; account?: string | null;
}): Promise<{ error?: string }> {
  const f = o.file;
  const accs = receiptAccounts(me);
  if (accs.length && !accs.some((a) => a.key === o.account)) return { error: "Paranın geldiği hesabı seçin." };
  if (!f || !f.size) return { error: "Dosya seçin." };
  if (f.size > MAX) return { error: "Dosya 10 MB'tan büyük olamaz." };
  const ext = TYPES[f.type];
  if (!ext) return { error: "Yalnız fotoğraf (JPG, PNG, WEBP) ya da PDF yüklenebilir. iPhone fotoğrafıysa ekran görüntüsü alıp onu yükleyin." };
  const refId = o.kind === "satis" ? o.customerId : o.adClientId;
  if (!refId) return { error: "Kayıt bulunamadı." };
  const buf = Buffer.from(await f.arrayBuffer());
  const sha256 = createHash("sha256").update(buf).digest("hex");
  const path = `${me.company_id}/${o.kind}/${refId}/${randomUUID()}.${ext}`;
  const { error: ue } = await supabase.storage.from("receipts").upload(path, buf, { contentType: f.type, upsert: false });
  if (ue) return { error: "Dosya yüklenemedi: " + ue.message };
  const { data: row, error } = await supabase.from("payment_receipts").insert({
    company_id: me.company_id, kind: o.kind, uploaded_by: me.id, path, sha256,
    file_name: f.name.slice(0, 200), mime: f.type, size_bytes: f.size,
    customer_id: o.kind === "satis" ? o.customerId : null, sale_id: o.kind === "satis" ? (o.saleId ?? null) : null,
    ad_client_id: o.kind === "reklam" ? o.adClientId : null, period: o.period ?? null, declared_amount: o.declared ?? null, account_key: o.account ?? null,
  }).select("id").single();
  if (error || !row) {
    await supabase.storage.from("receipts").remove([path]);
    return { error: "Dekont kaydedilemedi: " + (error?.message ?? "") };
  }
  after(async () => {
    try { await supabase.functions.invoke("ai", { body: { action: "receipt_check", receipt_id: row.id } }); } catch {}
  });
  return {};
}

/** Görüntülenecek dekontlar için 1 saatlik imzalı bağlantılar. */
export async function receiptUrls(supabase: SB, paths: string[]): Promise<Record<string, string>> {
  if (!paths.length) return {};
  const { data } = await supabase.storage.from("receipts").createSignedUrls(paths, 3600);
  const m: Record<string, string> = {};
  for (const d of data ?? []) if (d.path && d.signedUrl) m[d.path] = d.signedUrl;
  return m;
}
