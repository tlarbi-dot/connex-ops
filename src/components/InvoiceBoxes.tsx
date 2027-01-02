'use client';
import { useEffect, useRef, useState } from 'react';
import { invoiceParts, type Terms } from '@/lib/billing';

const show = (v: number) => v.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Our fee and the outlay are typed; the disbursement fee, the VAT and the total follow while typing. The server works them out again. */
export function InvoiceBoxes({ fee, outlay, terms, outlayHint }: { fee: number | null; outlay: number | null; terms: Terms; outlayHint?: string }) {
  const first = { fee: fee ? String(fee) : '', outlay: outlay ? String(outlay) : '' };
  const [v, setV] = useState(first), ref = useRef<HTMLInputElement>(null);
  // After saving, the form goes back to its starting values: so do these boxes.
  useEffect(() => {
    const back = () => setV({ fee: fee ? String(fee) : '', outlay: outlay ? String(outlay) : '' });
    back();
    const form = ref.current?.form; form?.addEventListener('reset', back);
    return () => form?.removeEventListener('reset', back);
  }, [fee, outlay]);
  const p = invoiceParts(Number(v.fee) || 0, Number(v.outlay) || 0, terms);
  return (<>
    <label className="fld"><span>Our fees, without VAT</span><input ref={ref} name="fee" type="number" min="0" step="any" value={v.fee} onChange={(e) => setV({ ...v, fee: e.target.value })} /></label>
    <label className="fld"><span>Outlay</span><input name="refund_amount" type="number" min="0" step="any" value={v.outlay} onChange={(e) => setV({ ...v, outlay: e.target.value })} />{outlayHint && <span className="stamp">{outlayHint}</span>}</label>
    <dl className="kv invoice-sum" aria-live="polite">
      <dt>Disbursement fee{terms.pct ? `, ${terms.pct}% of the outlay` : ''}</dt><dd>{terms.pct ? show(p.disbursement) : 'None agreed'}</dd>
      <dt>VAT, {terms.vat}% of our fees{terms.pct ? ' and the disbursement fee' : ''}</dt><dd>{show(p.vat)}</dd>
      <dt><b>Total of the invoice</b></dt><dd><b>{show(p.amount)}</b></dd>
    </dl>
  </>);
}
