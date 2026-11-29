import type { ReceiptAccount } from "@/lib/receipts";

/** Paranın geldiği şirket hesabı seçimi (Ayarlar'da tanımlanan hesaplar). */
export default function AccountSelect({ accounts, required = true }: { accounts: ReceiptAccount[]; required?: boolean }) {
  if (!accounts.length) return null;
  return (
    <div><label className="label">Hangi hesaba geldi?</label>
      <select name="account" className="input" required={required} defaultValue="">
        <option value="" disabled>Hesap seçin…</option>
        {accounts.map((a) => <option key={a.key} value={a.key}>{a.name}{a.bank ? ` · ${a.bank}` : ""}{a.iban_last4 ? ` (…${a.iban_last4})` : ""}</option>)}
      </select></div>
  );
}
