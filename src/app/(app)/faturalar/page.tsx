import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import ActionForm from "@/components/ActionForm";
import { dateTime, tl } from "@/lib/format";
import { markInvoice } from "./actions";

type Row = {
  id: number; customer_id: number; kind: string; title: string; tax_no: string | null; tax_office: string | null; address: string | null;
  email: string | null; note: string | null; status: string; invoice_no: string | null; created_at: string; issued_at: string | null;
  customer: { full_name: string; phone: string | null } | null; creator: { full_name: string } | null;
  sale: { amount: number; order_date: string } | null;
};

export default async function InvoicesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const me = await requireRole(["admin", "yonetici", "dataci", "analist"]);
  const sp = await searchParams;
  const tab = sp.durum === "kesildi" ? "kesildi" : "bekliyor";
  const supabase = await createClient();
  const { data } = await supabase.from("invoice_requests")
    .select("id, customer_id, kind, title, tax_no, tax_office, address, email, note, status, invoice_no, created_at, issued_at, customer:customers(full_name, phone), creator:profiles!created_by(full_name), sale:sales(amount, order_date)")
    .eq("status", tab).order("created_at", { ascending: tab === "bekliyor" }).limit(300);
  const rows = (data ?? []) as unknown as Row[];
  const canMark = me.role !== "analist";

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <div>
        <h1 className="text-3xl font-bold">🧾 Faturalar</h1>
        <p className="text-slate-600">Satışçının müşteri sayfasından girdiği fatura bilgileri. Faturayı kesince fatura numarasını yazıp &quot;Kesildi&quot; deyin; satışçıya bildirim gider.</p>
      </div>
      <div className="flex gap-2">
        <Link href="/faturalar" className={tab === "bekliyor" ? "btn" : "btn-light"}>Kesilecek</Link>
        <Link href="/faturalar?durum=kesildi" className={tab === "kesildi" ? "btn" : "btn-light"}>Kesilenler</Link>
      </div>
      <div className="card p-0">
        {rows.length ? (
          <ul className="divide-y divide-slate-100">
            {rows.map((r) => (
              <li key={r.id} className="px-4 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <b>{r.title}</b><span className="pill">{r.kind === "kurumsal" ? "Kurumsal" : "Bireysel"}</span>
                  {r.sale && <span className="text-sm text-slate-600">{tl(r.sale.amount)} · {r.sale.order_date}</span>}
                  <span className="text-xs text-slate-500">{r.creator?.full_name} · {dateTime(r.created_at)}</span>
                </div>
                <div className="text-sm text-slate-700">
                  {[r.tax_no && (r.kind === "kurumsal" ? `VKN ${r.tax_no}` : `TC ${r.tax_no}`), r.tax_office && `VD ${r.tax_office}`, r.address, r.email].filter(Boolean).join(" · ")}
                </div>
                <div className="text-xs"><Link href={`/datalar/${r.customer_id}`} className="text-blue-700 hover:underline">Müşteri: {r.customer?.full_name}</Link>{r.note ? ` · Not: ${r.note}` : ""}</div>
                {r.status === "bekliyor" && canMark && (
                  <div className="mt-2 flex flex-wrap items-start gap-2">
                    <ActionForm action={markInvoice} submitLabel="✅ Kesildi" className="flex items-start gap-2" resetOnSuccess={false}>
                      <input type="hidden" name="id" value={r.id} /><input type="hidden" name="status" value="kesildi" />
                      <input name="invoice_no" placeholder="Fatura no" className="input w-40 py-1 text-sm" />
                    </ActionForm>
                    <ActionForm action={markInvoice} submitLabel="İptal" resetOnSuccess={false} confirm="Bu fatura isteği iptal edilsin mi?">
                      <input type="hidden" name="id" value={r.id} /><input type="hidden" name="status" value="iptal" />
                    </ActionForm>
                  </div>
                )}
                {r.status === "kesildi" && <div className="mt-1 text-xs text-green-700">✅ {r.invoice_no ?? ""} · {r.issued_at ? dateTime(r.issued_at) : ""}</div>}
              </li>
            ))}
          </ul>
        ) : <p className="p-4 text-sm text-slate-500">{tab === "bekliyor" ? "Kesilecek fatura yok." : "Kayıt yok."}</p>}
      </div>
    </div>
  );
}
