"use client";

import { useActionState } from "react";
import { ignoreReceipt } from "@/app/actions/receipts";

/** Yönetici ekranı: uyuşmayan dekont için "Yoksay" (isteğe bağlı not) ya da yoksayılanı geri alma. */
export default function ReceiptIgnore({ id, customerId, ignored }: { id: number; customerId?: number | null; ignored?: boolean }) {
  const [state, action, pending] = useActionState(ignoreReceipt, null);
  return (
    <form action={action} className="flex flex-wrap items-center gap-1">
      <input type="hidden" name="id" value={id} />
      {customerId ? <input type="hidden" name="customer_id" value={customerId} /> : null}
      {ignored ? (
        <>
          <input type="hidden" name="undo" value="1" />
          <button className="text-xs text-slate-500 underline" disabled={pending}>{pending ? "…" : "Geri al"}</button>
        </>
      ) : (
        <>
          <input name="note" placeholder="Not (isteğe bağlı)" className="input h-7 w-36 px-2 py-0 text-xs" />
          <button className="rounded bg-slate-700 px-2 py-1 text-xs font-medium text-white hover:bg-slate-800" disabled={pending}>
            {pending ? "…" : "Yoksay"}
          </button>
        </>
      )}
      {state?.error && <span className="text-xs text-red-700">{state.error}</span>}
    </form>
  );
}
