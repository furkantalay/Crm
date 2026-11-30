import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import ActionForm from "@/components/ActionForm";
import { dateTime, tl } from "@/lib/format";
import { decideLinkRequest } from "./actions";

type Row = {
  id: number; customer_id: number; amount: number; floor: number | null; provider: string; product_ids: string[]; description: string | null;
  reason: string | null; status: string; decision_note: string | null; created_at: string; decided_at: string | null;
  customer: { full_name: string } | null; requester: { full_name: string } | null; decider: { full_name: string } | null;
};

export default async function LinkApprovalPage() {
  const me = await requireRole(["admin", "yonetici", "analist"]);
  const supabase = await createClient();
  const [{ data }, { data: products }] = await Promise.all([
    supabase.from("payment_link_requests")
      .select("id, customer_id, amount, floor, provider, product_ids, description, reason, status, decision_note, created_at, decided_at, customer:customers(full_name), requester:profiles!requested_by(full_name), decider:profiles!decided_by(full_name)")
      .order("created_at", { ascending: false }).limit(100),
    supabase.from("products").select("id, name, list_price"),
  ]);
  const rows = (data ?? []) as unknown as Row[];
  const pname = new Map((products ?? []).map((p) => [p.id as string, p]));
  const open = rows.filter((r) => r.status === "bekliyor");
  const done = rows.filter((r) => r.status !== "bekliyor").slice(0, 40);
  const canDecide = me.role === "admin" || me.role === "yonetici";

  const Item = ({ r }: { r: Row }) => {
    const items = (r.product_ids ?? []).map((id) => pname.get(id)).filter(Boolean);
    const list = items.reduce((t, p) => t + Number(p!.list_price ?? 0), 0);
    return (
      <li className="px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <b className="text-lg">{tl(r.amount)}</b>
          <span className="text-sm text-slate-500">alt tutar {tl(r.floor)}{list ? ` · liste ${tl(list)} · indirim %${Math.max(0, Math.round(100 * (1 - r.amount / list)))}` : ""}</span>
          <span className="pill">{r.provider === "stripe" ? "Stripe" : "iyzico"}</span>
        </div>
        <div className="text-sm">
          <Link href={`/datalar/${r.customer_id}`} className="font-medium text-blue-700 hover:underline">{r.customer?.full_name}</Link>
          {" · "}{r.requester?.full_name} · {items.map((p) => p!.name).join(" + ")} · <span className="text-slate-500">{dateTime(r.created_at)}</span>
        </div>
        {r.reason && <div className="mt-1 rounded bg-slate-50 px-2 py-1 text-sm">Gerekçe: {r.reason}</div>}
        {r.status === "bekliyor" && canDecide && (
          <div className="mt-2 flex flex-wrap items-start gap-2">
            <ActionForm action={decideLinkRequest} submitLabel="✅ Onayla, bağlantıyı oluştur" resetOnSuccess={false}>
              <input type="hidden" name="id" value={r.id} /><input type="hidden" name="ok" value="1" />
            </ActionForm>
            <ActionForm action={decideLinkRequest} submitLabel="❌ Onaylama" className="flex items-start gap-2" resetOnSuccess={false}>
              <input type="hidden" name="id" value={r.id} /><input type="hidden" name="ok" value="0" />
              <input name="note" placeholder="Neden? (satışçıya gider)" className="input w-56 py-1 text-sm" />
            </ActionForm>
          </div>
        )}
        {r.status !== "bekliyor" && (
          <div className="mt-1 text-xs text-slate-500">
            {r.status === "onaylandi" ? "✅ Onaylandı" : "❌ Onaylanmadı"} · {r.decider?.full_name} · {r.decided_at ? dateTime(r.decided_at) : ""}{r.decision_note ? ` · ${r.decision_note}` : ""}
          </div>
        )}
      </li>
    );
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-3xl font-bold">🟠 Ödeme bağlantısı onayları</h1>
        <p className="text-slate-600">Satışçı, eğitimin alt tutarının altında bağlantı istediğinde buraya düşer. Onaylarsanız bağlantı müşteri sayfasında oluşur ve satışçıya bildirim gider. Alt tutarlar: Ayarlar → Eğitim alt tutarları.</p>
      </div>
      <div className="card p-0">
        <h2 className="p-4 pb-0 text-lg font-semibold">Bekleyen ({open.length})</h2>
        {open.length ? <ul className="divide-y divide-slate-100">{open.map((r) => <Item key={r.id} r={r} />)}</ul> : <p className="p-4 text-sm text-slate-500">Bekleyen onay yok.</p>}
      </div>
      <div className="card p-0">
        <h2 className="p-4 pb-0 text-lg font-semibold">Son kararlar</h2>
        {done.length ? <ul className="divide-y divide-slate-100">{done.map((r) => <Item key={r.id} r={r} />)}</ul> : <p className="p-4 text-sm text-slate-500">Henüz yok.</p>}
      </div>
    </div>
  );
}
