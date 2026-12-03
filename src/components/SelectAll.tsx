"use client";

import { useEffect, useRef, useState } from "react";

/** Aynı formdaki `name` adlı tüm kutuları tek tıkla işaretler / kaldırır. */
export default function SelectAll({ name, label }: { name: string; label?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  const [count, setCount] = useState({ checked: 0, total: 0 });

  const boxes = () =>
    Array.from(ref.current?.form?.querySelectorAll<HTMLInputElement>(`input[type=checkbox][name="${name}"]`) ?? []);

  useEffect(() => {
    const form = ref.current?.form;
    if (!form) return;
    const sync = () => {
      const all = boxes();
      const checked = all.filter((b) => b.checked).length;
      setCount({ checked, total: all.length });
      if (ref.current) {
        ref.current.checked = all.length > 0 && checked === all.length;
        ref.current.indeterminate = checked > 0 && checked < all.length;
      }
    };
    sync();
    const onReset = () => setTimeout(sync, 0);
    form.addEventListener("change", sync);
    form.addEventListener("reset", onReset);
    return () => { form.removeEventListener("change", sync); form.removeEventListener("reset", onReset); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name]);

  const toggle = (on: boolean) => {
    boxes().forEach((b) => { b.checked = on; });
    ref.current?.form?.dispatchEvent(new Event("change", { bubbles: true }));
  };

  return (
    <label className="inline-flex cursor-pointer items-center gap-1 whitespace-nowrap font-normal" title="Bu sayfadakilerin tümünü seç">
      <input ref={ref} type="checkbox" onChange={(e) => toggle(e.target.checked)} />
      {label && <span>{label}{count.checked > 0 ? ` (${count.checked}/${count.total})` : ""}</span>}
    </label>
  );
}
