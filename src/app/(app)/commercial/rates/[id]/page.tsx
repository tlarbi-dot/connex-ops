import Link from 'next/link';
import { notFound } from 'next/navigation';
import { db } from '@/lib/supabase/server';
import { isId, ok, staffMap } from '@/lib/data';
import { canWrite } from '@/lib/roles';
import { exact, fmtDate, fmtDateTime } from '@/lib/format';
import { commercial, loadSuppliers } from '@/lib/quotation/data';
import { inDays, linesOf, rateLines } from '@/lib/quotation/parts';
import { Back, Popover } from '@/components/form';
import { RateForm } from '@/components/RateForm';
import { SubmitButton } from '@/components/SubmitButton';
import { PageHead, one, type SP } from '@/components/ui';
import { archiveRate, saveRate } from '../../actions';
import { about, Locked } from '../../parts';
import { RateStatus } from '../../Rates';

export const metadata = { title: 'Supplier rate' };

/** One rate of a supplier: to fill in their answer, or to correct it. */
export default async function OneRate(props: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  const { id } = await props.params, answer = one((await props.searchParams).answer), { me, may } = await commercial();
  if (!may) return <Locked title="Supplier rate" />;
  if (!isId(id)) notFound();
  const r = ok(await db().from('supplier_rates').select('*, rate_suppliers(name, country, contact, email, phone), quotations(id, quote_no, client, lines)').eq('id', id).maybeSingle()).data;
  if (!r || !r.quotations) notFound();
  const today = inDays(0), cur = r.currency.trim(), q = r.quotations, back = `/commercial/quotations/${q.id}`, write = canWrite(me.role) && !r.archived, who = r.rate_suppliers?.name ?? '—', names = await staffMap(), used = linesOf(q).some((l) => l.r === r.id);
  return (
    <>
      <PageHead art="invoice" title={who} crumb={<Link href={back}>{q.quote_no} · {q.client}</Link>}
        sub={<div className="stack xs-gap"><span className="row"><RateStatus r={r} today={today} />{r.archived && <span className="small">Archived</span>}</span><span className="small">{r.rate_suppliers && about(r.rate_suppliers)}</span><span className="small">Written down by {(r.created_by && names.get(r.created_by)) || '—'} on {fmtDateTime(r.created_at)}</span></div>}
        actions={write ? <Popover label="Archive" title="Archive this rate?" cls="btn"><form action={archiveRate} className="stack"><Back to={back} /><input type="hidden" name="id" value={id} /><p>It leaves the lists. Nothing is deleted{used ? ', and the lines on the quotation stay as they are' : ''}.</p><SubmitButton className="btn acc">Archive the rate</SubmitButton></form></Popover> : undefined} />
      {used && write && <p className="callout blue">This rate is on the quotation. A change here does not change the quotation: press “Use again” there afterwards.</p>}
      {write ? <RateForm key={r.updated_at} action={saveRate} suppliers={(await loadSuppliers()).map((s) => ({ name: s.name, about: about(s) }))} today={today} back={`/commercial/rates/${id}`}
        r={{ id, quotation_id: q.id, supplier: who, status: answer && r.status === 'Waiting' ? 'Received' : r.status, asked_on: r.asked_on, received_on: r.received_on, valid_until: r.valid_until, incoterm: r.incoterm, transit: r.transit, currency: cur, lines: rateLines(r), notes: r.notes }} />
        : <section className="card pad stack"><h2>What they charge us</h2><dl className="kv">{rateLines(r).map((l, i) => <div key={i} style={{ display: 'contents' }}><dt>{l.d}</dt><dd>{exact(l.cost, cur)}{l.qty !== 1 && ` × ${l.qty}`}</dd></div>)}<dt>Total</dt><dd>{exact(r.total, cur)}</dd><dt>Asked on</dt><dd>{fmtDate(r.asked_on)}</dd><dt>Answered on</dt><dd>{fmtDate(r.received_on)}</dd><dt>Valid until</dt><dd>{fmtDate(r.valid_until)}</dd><dt>Incoterm</dt><dd>{r.incoterm ?? '—'}</dd><dt>Transit time</dt><dd>{r.transit ?? '—'}</dd><dt>Notes</dt><dd>{r.notes ?? '—'}</dd></dl></section>}
    </>
  );
}
