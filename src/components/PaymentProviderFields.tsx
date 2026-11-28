"use client";

import { useState } from "react";

/** Ödeme bağlantısı: iyzico her zaman TL (taksitli); Stripe tek çekim, varsayılan TL, gerekirse USD / EUR. */
export default function PaymentProviderFields() {
  const [provider, setProvider] = useState("iyzico");
  const [currency, setCurrency] = useState("TRY");
  const sign = provider === "stripe" ? ({ USD: "$", EUR: "€" } as Record<string, string>)[currency] ?? "₺" : "₺";
  return (
    <>
      <div><label className="label">Ödeme sistemi</label>
        <select name="provider" className="input" value={provider} onChange={(e) => setProvider(e.target.value)}>
          <option value="iyzico">iyzico (TL, taksitli)</option>
          <option value="stripe">Stripe (tek çekim)</option>
        </select></div>
      {provider === "stripe" ? (
        <div><label className="label">Para birimi</label>
          <select name="currency" className="input" value={currency} onChange={(e) => setCurrency(e.target.value)}>
            <option value="TRY">TL ₺</option>
            <option value="USD">USD $ (yurt dışı müşteri)</option>
            <option value="EUR">EUR € (yurt dışı müşteri)</option>
          </select></div>
      ) : <div />}
      <div><label className="label">Tutar ({sign})</label><input name="amount" inputMode="decimal" className="input" required /></div>
    </>
  );
}
