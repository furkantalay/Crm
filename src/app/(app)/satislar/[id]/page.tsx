import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import ActionForm from "@/components/ActionForm";
import { tl } from "@/lib/format";
import { updateSale, setSaleActive } from "./actions";

export default async function SaleEditPage({ params }: { params: Promise<{ id: string }> }) {
  await requireRole(["admin", "yonetici"]);
  const { id } = await params;
  const supabase = await createClient();
  const [{ data: s }, { data: lookups }, { data: sellers }, { data: products }, { data: links }] = await Promise.all([
    supabase.from("sales").select("id, customer_id, seller_id, order_date, amount, payer_name, bank_id, sale_source_id, payment_method_id, installments, data_type_id, note, is_active, customer:customers(full_name)").eq("id", id).maybeSingle(),
    supabase.from("lookups").select("id, category, label").in("category", ["sale_source", "payment_method", "bank", "data_type"]).eq("is_active", true).order("sort_order"),
    supabase.from("profiles").select("id, full_name, is_active").eq("role", "satisci").order("full_name"),
    supabase.from("products").select("id, name, list_price").eq("is_active", true).order("list_price", { ascending: false }),
    supabase.from("sale_products").select("product_id").eq("sale_id", id),
  ]);
  if (!s) notFound();
  const L = (c: string) => (lookups ?? []).filter((l) => l.category === c);
  const chosen = new Set((links ?? []).map((l) => l.product_id));
  const cust = (s as unknown as { customer: { full_name: string } | null }).customer;

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div>
        <Link href="/satislar" className="text-sm text-blue-700 hover:underline">← Satışlar</Link>
        <h1 className="text-3xl font-bold">Satışı düzenle</h1>
        <p className="text-slate-600">
          <Link href={`/datalar/${s.customer_id}`} className="font-medium text-blue-700 hover:underline">{cust?.full_name}</Link> · {tl(s.amount)} · {s.order_date}
          {!s.is_active && <span className="pill ml-2 bg-red-100 text-red-800">pasif (iptal)</span>}
        </p>
        <p className="text-sm text-slate-500">Her değişiklik müşterinin geçmişine kimin neyi değiştirdiğiyle birlikte yazılır.</p>
      </div>

      <ActionForm action={updateSale} submitLabel="Kaydet" resetOnSuccess={false} className="card space-y-3">
        <input type="hidden" name="id" value={s.id} />
        <input type="hidden" name="customer_id" value={s.customer_id} />
        <div className="grid grid-cols-2 gap-3">
          <div><label className="label">Tutar (₺)</label><input name="amount" defaultValue={String(s.amount)} inputMode="decimal" className="input" required /></div>
          <div><label className="label">Sipariş tarihi</label><input type="date" name="order_date" defaultValue={s.order_date} className="input" required /></div>
          <div><label className="label">Satışçı</label>
            <select name="seller_id" defaultValue={s.seller_id ?? ""} className="input"><option value="">-</option>
              {(sellers ?? []).map((p) => <option key={p.id} value={p.id}>{p.full_name}{p.is_active ? "" : " (pasif)"}</option>)}</select></div>
          <div><label className="label">Satış kaynağı</label>
            <select name="sale_source_id" defaultValue={s.sale_source_id ?? ""} className="input"><option value="">-</option>
              {L("sale_source").map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}</select></div>
          <div><label className="label">Ödeme şekli</label>
            <select name="payment_method_id" defaultValue={s.payment_method_id ?? ""} className="input"><option value="">-</option>
              {L("payment_method").map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}</select></div>
          <div><label className="label">Taksit</label><input name="installments" defaultValue={s.installments ?? ""} inputMode="numeric" className="input" /></div>
          <div><label className="label">Banka</label>
            <select name="bank_id" defaultValue={s.bank_id ?? ""} className="input"><option value="">-</option>
              {L("bank").map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}</select></div>
          <div><label className="label">Data tipi</label>
            <select name="data_type_id" defaultValue={s.data_type_id ?? ""} className="input"><option value="">-</option>
              {L("data_type").map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}</select></div>
          <div className="col-span-2"><label className="label">Ödeyen</label><input name="payer_name" defaultValue={s.payer_name ?? ""} className="input" /></div>
        </div>
        <div>
          <div className="label">Eğitimler</div>
          <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
            {(products ?? []).map((p) => (
              <label key={p.id} className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="product_ids" value={p.id} defaultChecked={chosen.has(p.id)} />
                <span>{p.name} <span className="text-xs text-slate-500">({tl(p.list_price)})</span></span>
              </label>
            ))}
          </div>
        </div>
        <div><label className="label">Not</label><textarea name="note" rows={2} defaultValue={s.note ?? ""} className="input" /></div>
      </ActionForm>

      <ActionForm action={setSaleActive} resetOnSuccess={false} className="card flex items-center justify-between gap-3"
                  submitLabel={s.is_active ? "Satışı pasife al (iptal)" : "Satışı yeniden aktif et"}
                  confirm={s.is_active ? "Bu satış iptal edilsin mi? Ciro ve primden düşer; kayıt silinmez." : undefined}>
        <input type="hidden" name="id" value={s.id} />
        <input type="hidden" name="on" value={s.is_active ? "0" : "1"} />
        <span className="text-sm text-slate-600">{s.is_active ? "İade ya da iptal olan satışı pasife alın; ciro ve primden düşer, kayıt silinmez." : "Bu satış şu an ciroya ve prime dahil değil."}</span>
      </ActionForm>
    </div>
  );
}
