import Link from 'next/link';
import { db } from '@/lib/supabase/server';
import { every } from '@/lib/data';
import { canWrite } from '@/lib/roles';
import { count, exact, fmtDate } from '@/lib/format';
import { commercial, loadSuppliers } from '@/lib/quotation/data';
import { inDays, KINDS, linesOf, rateLines, rateOld, type Supplier } from '@/lib/quotation/parts';
import { x } from '@/lib/cells';
import { Back, Field, Popover, Select } from '@/components/form';
import { SubmitButton } from '@/components/SubmitButton';
import { Table } from '@/components/Table';
import { Empty, Fig, PageHead, one, type SP } from '@/components/ui';
import { saveSupplier } from '../actions';
import { Locked, Team } from '../parts';
import { RateStatus } from '../Rates';

export const metadata = { title: 'Supplier rates' };

const SupplierForm = ({ s }: { s?: Supplier }) => <form action={saveSupplier} className="stack"><Back to="/commercial/rates" />{s && <input type="hidden" name="id" value={s.id} />}
  <Field label="Name" name="name" defaultValue={s?.name} required /><Select label="Company or individual" name="kind" options={KINDS} defaultValue={s?.kind ?? 'Company'} /><Field label="Country" name="country" defaultValue={s?.country} placeholder="e.g. China" />
  <Field label="Contact person" name="contact" defaultValue={s?.contact} /><Field label="Email" name="email" type="email" defaultValue={s?.email} /><Field label="Phone or WhatsApp" name="phone" defaultValue={s?.phone} /><Field label="Notes" name="notes" type="textarea" defaultValue={s?.notes} placeholder="e.g. Good for ex-works Guangdong" />
  <SubmitButton className="btn acc">Save the supplier</SubmitButton></form>;

/** Everybody who gives us rates, and every rate they gave. */
export default async function SupplierRates(props: { searchParams: Promise<SP> }) {
  const sp = await props.searchParams, { me, may } = await commercial();
  if (!may) return <Locked title="Supplier rates" />;
  const [suppliers, all] = await Promise.all([loadSuppliers(), every((a, b) => db().from('supplier_rates').select('*, rate_suppliers(name, country), quotations(id, quote_no, client, route_from, route_to, lines)').eq('archived', false).order('created_at', { ascending: false }).order('id').range(a, b))]);
  const today = inDays(0), write = canWrite(me.role), find = (one(sp.q) ?? '').trim().toLowerCase();
  const route = (r: (typeof all)[number]) => [r.quotations?.route_from, r.quotations?.route_to].filter(Boolean).join(' → ');
  const list = find ? all.filter((r) => [r.rate_suppliers?.name, r.rate_suppliers?.country, r.quotations?.quote_no, r.quotations?.client, route(r), r.incoterm, ...rateLines(r).map((l) => l.d)].some((v) => v?.toLowerCase().includes(find))) : all;
  const used = (r: (typeof all)[number]) => !!r.quotations && linesOf(r.quotations).some((l) => l.r === r.id), waiting = all.filter((r) => r.status === 'Waiting');
  return (
    <>
      <PageHead art="invoice" title="Supplier rates" sub="Who gives us rates, local and abroad, and what they charge. Add a rate from inside the quotation it is for." actions={<>{write && <Popover label="New supplier" title="New supplier" cls="btn acc"><SupplierForm /></Popover>}<Team back="/commercial/rates" /></>}>
        <div className="figs"><Fig v={waiting.length} n={<><b>Waiting for a rate</b><br />Asked, no answer yet</>} /><Fig v={all.filter((r) => r.status === 'Received').length} n={<><b>Rates received</b><br />{count(all.filter((r) => rateOld(r, today)).length, 'rate')} out of date</>} /><Fig v={all.filter(used).length} n={<><b>Used</b><br />On a quotation now</>} /><Fig v={suppliers.length} n={<><b>Suppliers</b><br />{count(new Set(suppliers.map((s) => s.country?.trim().toLowerCase()).filter(Boolean)).size, 'country', 'countries')}</>} /></div>
      </PageHead>
      <section className="card"><div className="sec-head"><h2>Rates</h2><form action="/commercial/rates" className="row nowrap"><input className="input" type="search" name="q" defaultValue={one(sp.q) ?? ''} placeholder="Supplier, country, place or client" aria-label="Search rates" /><button className="btn" type="submit">Search</button></form></div>
        {!list.length ? <Empty icon="report">{find ? 'No rate matches your search.' : 'No rates yet. Open a draft quotation and press “Add a supplier”.'}</Empty> : <Table excel="Supplier rates">
          <thead><tr><th>Supplier</th><th>For</th><th>Answer</th><th>What they charge</th><th className="r">Their total</th><th>Valid until</th></tr></thead>
          <tbody>{list.map((r) => <tr key={r.id} className="hover">
            <td className="wrap" {...x(r.rate_suppliers?.name ?? '', { Country: r.rate_suppliers?.country ?? null })}><Link className="go" href={`/commercial/rates/${r.id}`}>{r.rate_suppliers?.name ?? '—'}</Link><div className="xs muted">{[r.rate_suppliers?.country, r.incoterm, r.transit].filter(Boolean).join(' · ')}</div></td>
            <td className="wrap" {...x(r.quotations?.quote_no ?? '', { Client: r.quotations?.client ?? null, Route: route(r), Used: used(r) ? 'Yes' : 'No' })}>{r.quotations && <Link className="go mono" href={`/commercial/quotations/${r.quotations.id}`}>{r.quotations.quote_no}</Link>}<div className="small">{r.quotations?.client}</div><div className="xs muted">{route(r)}</div></td>
            <td {...x(r.status, { 'Asked on': r.asked_on, 'Answered on': r.received_on })}><RateStatus r={r} today={today} /><div className="xs muted">{r.received_on ? fmtDate(r.received_on) : `Asked ${fmtDate(r.asked_on)}`}</div>{used(r) && <div className="xs strong">On the quotation</div>}</td>
            <td className="wrap small">{rateLines(r).map((l) => `${l.d}: ${exact(l.cost, r.currency)}${l.qty === 1 ? '' : ` × ${l.qty}`}`).join(', ') || '—'}</td>
            <td className="r" {...x(r.status === 'Received' ? r.total : null, { Currency: r.currency })}>{r.status === 'Received' ? exact(r.total, r.currency) : '—'}</td><td className={rateOld(r, today) ? 'late' : ''} {...x(r.valid_until)}>{fmtDate(r.valid_until)}</td></tr>)}</tbody></Table>}</section>
      <section className="card"><div className="sec-head"><h2>Suppliers</h2></div>
        {!suppliers.length ? <Empty icon="report">No suppliers yet. They are added when you write down a rate, or with “New supplier”.</Empty> : <Table excel="Suppliers">
          <thead><tr><th>Supplier</th><th>Country</th><th>Contact</th><th className="r">Rates given</th><th className="r">Used</th><th /></tr></thead>
          <tbody>{suppliers.map((s) => { const own = all.filter((r) => r.supplier_id === s.id); return <tr key={s.id}><td className="wrap" {...x(s.name, { Kind: s.kind, Notes: s.notes })}><b>{s.name}</b><div className="xs muted">{s.kind}</div>{s.notes && <div className="xs muted">{s.notes}</div>}</td><td>{s.country ?? '—'}</td><td className="wrap" {...x(s.contact, { Email: s.email, Phone: s.phone })}>{s.contact ?? (s.email || s.phone ? '' : '—')}<div className="small">{[s.phone, s.email].filter(Boolean).join(' · ')}</div></td>
            <td className="r">{own.filter((r) => r.status === 'Received').length}</td><td className="r">{own.filter(used).length}</td><td>{write && <Popover label="Edit" title={s.name}><SupplierForm s={s} /></Popover>}</td></tr>; })}</tbody></Table>}</section>
    </>
  );
}
