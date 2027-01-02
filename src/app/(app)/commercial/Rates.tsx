import Link from 'next/link';
import { db } from '@/lib/supabase/server';
import { ok } from '@/lib/data';
import { exact, fmtDate } from '@/lib/format';
import { linesOf, rateLines, rateOld, type Quotation, type SupplierRate } from '@/lib/quotation/parts';
import { x } from '@/lib/cells';
import { Back, Field, Popover, Select } from '@/components/form';
import { SubmitButton } from '@/components/SubmitButton';
import { Table } from '@/components/Table';
import { Empty, Pill } from '@/components/ui';
import { applyRate } from './actions';

export const RateStatus = ({ r, today }: { r: SupplierRate; today: string }) => <Pill v={rateOld(r, today) ? 'Out of date' : r.status} />;

/** The rates for one quotation next to each other, and the button that puts one on the quotation with our part added. */
export async function Rates({ q, rates, today, write, draft }: { q: Quotation; rates: Record<string, number>; today: string; write: boolean; draft: boolean }) {
  const list = ok(await db().from('supplier_rates').select('*, rate_suppliers(name, country, kind)').eq('quotation_id', q.id).eq('archived', false).order('created_at')).data ?? [];
  if (!list.length && !draft) return null;
  const cur = q.currency.trim(), used = new Set(linesOf(q).map((l) => l.r).filter(Boolean)), here = `/commercial/quotations/${q.id}`;
  const inCur = (r: SupplierRate) => { const c = r.currency.trim(); return Math.round(r.total * (c === cur ? 1 : (rates[c] || 1) / q.fx_rate) * 100) / 100; };
  const add = write && <Link className="btn" href={`/commercial/rates/new?q=${q.id}`}>Add a supplier</Link>;
  return (
    <section className="card" id="rates"><div className="sec-head"><h2>Rates from suppliers</h2>{list.length > 0 && add}</div>
      {!list.length ? <Empty icon="report" action={add}>No supplier asked yet. Write down who you asked, and what they charge when they answer.</Empty> : <Table excel={`Supplier rates for ${q.quote_no}`}>
        <thead><tr><th>Supplier</th><th>Answer</th><th>What they charge</th><th className="r">Their total</th><th className="r">In {cur}</th><th>Valid until</th><th /></tr></thead>
        <tbody>{list.map((r) => { const who = r.rate_suppliers?.name ?? '—', got = r.status === 'Received', others = [...used].some((u) => u !== r.id); return (
          <tr key={r.id}>
            <td className="wrap" {...x(who, { Country: r.rate_suppliers?.country ?? null, Kind: r.rate_suppliers?.kind ?? null })}><Link className="go" href={`/commercial/rates/${r.id}`}>{who}</Link><div className="xs muted">{[r.rate_suppliers?.country, r.incoterm, r.transit].filter(Boolean).join(' · ')}</div></td>
            <td {...x(r.status, { 'Asked on': r.asked_on, 'Answered on': r.received_on })}><RateStatus r={r} today={today} /><div className="xs muted">{got || r.received_on ? fmtDate(r.received_on) : `Asked ${fmtDate(r.asked_on)}`}</div></td>
            <td className="wrap small">{rateLines(r).map((l) => `${l.d}: ${exact(l.cost, r.currency)}${l.qty === 1 ? '' : ` × ${l.qty}`}`).join(', ') || '—'}{r.notes && <div className="xs muted">{r.notes}</div>}</td>
            <td className="r" {...x(got ? r.total : null, { 'Rate currency': r.currency })}>{got ? exact(r.total, r.currency) : '—'}</td><td className="r" {...x(got ? inCur(r) : null)}>{got ? <b>{exact(inCur(r), cur)}</b> : '—'}</td>
            <td className={rateOld(r, today) ? 'late' : ''} {...x(r.valid_until)}>{fmtDate(r.valid_until)}</td>
            <td>{used.has(r.id) && <div className="small strong">On the quotation</div>}{got ? draft && <Popover label={used.has(r.id) ? 'Use again' : 'Use this rate'} title={`Use the rate of ${who}`} cls={used.has(r.id) ? 'btn sm' : 'btn sm acc'}>
              <form action={applyRate} className="stack"><Back to={here} /><input type="hidden" name="id" value={q.id} /><input type="hidden" name="rate" value={r.id} />
                <p className="small">Their {rateLines(r).length === 1 ? 'line goes' : `${rateLines(r).length} lines go`} on the quotation as our cost. We work out the price for the client with the percent below. You can still change every price.</p>
                {rateOld(r, today) && <p className="callout orange">This rate was valid until {fmtDate(r.valid_until)}. Ask if it still holds.</p>}
                <Field label="Percent to add" name="percent" type="number" min="0" required placeholder="e.g. 20" />
                <Select label="How to add it" name="how" defaultValue="markup" options={[{ value: 'markup', label: 'Markup on our cost (100 + 20% = 120)' }, { value: 'margin', label: 'Margin of the price (100 at 20% = 125)' }]} />
                {others && <Select label="Rates already on the quotation" name="only" defaultValue="0" options={[{ value: '0', label: 'Keep them, add this one' }, { value: '1', label: 'Take them off, use only this one' }]} />}
                <SubmitButton className="btn acc">Put it on the quotation</SubmitButton></form></Popover>
              : write && r.status === 'Waiting' && <Link className="btn sm acc" href={`/commercial/rates/${r.id}?answer=1`}>Write the rate</Link>}</td></tr>); })}</tbody></Table>}
    </section>);
}
