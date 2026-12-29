'use client';
import { useEffect, useRef, useState } from 'react';
import { CURRENCIES } from '@/lib/constants';

/**
 * The currency of a record and its exchange rate. The rate starts from Settings and can be typed over for this record.
 * GHS needs no rate. The database fills in the rate when it is left empty.
 */
export function CurrencyRate({ currency, rate, rates, disabled, label = 'Currency' }: { currency: string; rate?: number | null; rates: Record<string, number>; disabled?: boolean; label?: string }) {
  const first = String(rate ?? rates[currency] ?? '');
  const [cur, setCur] = useState(currency), [fx, setFx] = useState(first);
  const ref = useRef<HTMLSelectElement>(null);
  // After saving, the form goes back to its starting values: so do these two boxes.
  useEffect(() => {
    setCur(currency); setFx(first);
    const form = ref.current?.form, back = () => { setCur(currency); setFx(first); };
    form?.addEventListener('reset', back);
    return () => form?.removeEventListener('reset', back);
  }, [currency, first]);
  return (
    <>
      <label className="fld"><span>{label}</span>
        <select ref={ref} name="currency" value={cur} disabled={disabled} onChange={(e) => { const c = e.target.value; setCur(c); setFx(c === currency ? first : String(rates[c] ?? '')); }}>
          {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
        </select></label>
      {cur !== 'GHS' && <label className="fld"><span>Exchange rate</span>
        <input name="fx_rate" type="number" step="any" min="0.000001" value={fx} disabled={disabled} onChange={(e) => setFx(e.target.value)} />
        <span className="stamp">GHS for 1 {cur}{rates[cur] ? `. Settings: ${rates[cur]}` : ''}</span></label>}
    </>
  );
}
