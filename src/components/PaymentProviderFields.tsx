"use client";

import { useState } from "react";

/** Ödeme bağlantısı: iyzico seçiliyse para birimi gizli (her zaman TL); Stripe'ta yalnız USD / EUR. */
export default function PaymentProviderFields() {
  const [provider, setProvider] = useState("iyzico");
  const [currency, setCurrency] = useState("USD");
  const sign = provider === "stripe" ? (currency === "EUR" ? "€" : "$") : "₺";
  return (
    <>
      <div><label className="label">Ödeme sistemi</label>
        <select name="provider" className="input" value={provider} onChange={(e) => setProvider(e.target.value)}>
          <option value="iyzico">iyzico (TL, taksitli)</option>
          <option value="stripe">Stripe (döviz, tek çekim)</option>
        </select></div>
      {provider === "stripe" ? (
        <div><label className="label">Para birimi</label>
          <select name="currency" className="input" value={currency} onChange={(e) => setCurrency(e.target.value)}>
            <option value="USD">USD $</option>
            <option value="EUR">EUR €</option>
          </select></div>
      ) : <div />}
      <div><label className="label">Tutar ({sign})</label><input name="amount" inputMode="decimal" className="input" required /></div>
    </>
  );
}
