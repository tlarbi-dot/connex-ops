import Link from 'next/link';
import { notFound } from 'next/navigation';
import { db } from '@/lib/supabase/server';
import { isId, ok, staffMap } from '@/lib/data';
import { ratesOf } from '@/lib/metrics';
import { canWrite } from '@/lib/roles';
import { exact, fmtDate, fmtDateTime } from '@/lib/format';
import { commercial, formLists } from '@/lib/quotation/data';
import { expired, incotermName, inDays, lineSum, linesOf, nextStep, pct, totals, type Quotation } from '@/lib/quotation/parts';
import { x } from '@/lib/cells';
import { Back, Field, Popover } from '@/components/form';
import { QuoteForm } from '@/components/QuoteForm';
import { SubmitButton } from '@/components/SubmitButton';
import { Table } from '@/components/Table';
import { Empty, Fig, PageHead } from '@/components/ui';
import { archiveQuotation, changeQuotation, markAccepted, markDeclined, markSent, saveQuotation, undoAnswer } from '../../actions';
import { FollowUp } from '../../FollowUp';
import { Locked, PdfButtons, QuoteStatus } from '../../parts';
import { Rates } from '../../Rates';

export const metadata = { title: 'Quotation' };

/** One quotation: the form while it is a draft; after that what was sent, the answer and every follow-up. */
export default async function OneQuotation(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params, { me, settings, may } = await commercial();
  if (!may) return <Locked title="Quotation" />;
  if (!isId(id)) notFound();
  const q = ok(await db().from('quotations').select('*').eq('id', id).maybeSingle()).data;
  if (!q) notFound();
  const [names, calls] = await Promise.all([staffMap(), db().from('quotation_followups').select('*').eq('quotation_id', id).eq('archived', false).order('done_on', { ascending: false }).order('created_at', { ascending: false }).then(ok)]);
  const today = inDays(0), here = `/commercial/quotations/${id}`, cur = q.currency.trim(), lines = linesOf(q), t = totals(lines, cur, q.fx_rate, q.tax_pct), next = nextStep(q, today), write = canWrite(me.role) && !q.archived, draft = q.status === 'Draft' && write;
  const form = (action: (fd: FormData) => Promise<void>, children: React.ReactNode, save: string) => <form action={action} className="stack"><Back to={here} /><input type="hidden" name="id" value={id} />{children}<SubmitButton className="btn acc">{save}</SubmitButton></form>;
  const declined = <Popover label="Declined" title="Why was it declined?" cls="btn">{form(markDeclined, <><Field label="Date of the answer" name="decided_on" type="date" defaultValue={today} required /><Field label="Reason" name="decided_note" type="textarea" required placeholder="e.g. Price too high, chose another agent" /></>, 'Save as declined')}</Popover>;
  const archive = <Popover label="Archive" title={`Archive ${q.quote_no}?`} cls="btn">{form(archiveQuotation, <p>It leaves the lists. Nothing is deleted, and the change stays in the log.</p>, 'Archive the quotation')}</Popover>;
  const change = <Popover label="Change the quotation" title="Change the quotation" cls="btn">{form(changeQuotation, <p>It becomes a draft again{q.sent_on ? `, as revision ${q.revision + 1}` : ''}. Send the client the new PDF after you change it.</p>, 'Change it')}</Popover>;
  const rates = <Rates q={q} rates={ratesOf(settings)} today={today} write={write} draft={draft} />;
  return (
    <>
      <PageHead art="invoice" title={q.quote_no} mono crumb={<Link href="/commercial/quotations">All quotations</Link>}
        sub={<div className="stack xs-gap"><b className="strong">{q.client}</b><span className="row"><QuoteStatus q={q} today={today} />{q.revision > 1 && <span className="small">Revision {q.revision}</span>}{q.archived && <span className="small">Archived</span>}</span></div>}
        actions={draft ? undefined : <><PdfButtons q={q} />{write && q.status === 'Sent' && <><Popover label="Accepted" title="The client accepted" cls="btn">{form(markAccepted, <><Field label="Date of the answer" name="decided_on" type="date" defaultValue={today} required /><Field label="Note" name="decided_note" type="textarea" placeholder="e.g. Confirmed by email" /></>, 'Save as accepted')}</Popover>{declined}{change}</>}
          {write && q.status === 'Declined' && <>{change}{archive}</>}
          {write && q.sent_on && ['Accepted', 'Declined'].includes(q.status) && <Popover label="Undo the answer" title="Undo the answer" cls="btn">{form(undoAnswer, <p>The quotation goes back to waiting for an answer.</p>, 'Undo the answer')}</Popover>}</>}>
        {!draft && <div className="figs amounts">
          <Fig v={exact(t.price, cur)} n={<><b>Client pays</b><br />{t.tax ? `${exact(t.total, cur)} with tax` : 'No tax added'}</>} /><Fig v={exact(t.cost, cur)} n={<><b>Our cost</b><br />{t.unknown ? `${t.unknown} ${t.unknown === 1 ? 'line' : 'lines'} without a cost` : 'All lines have a cost'}</>} bad={t.unknown > 0} />
          <Fig v={exact(t.profit, cur)} n={<><b>{t.profit < 0 ? 'We lose' : 'We make'}</b><br />{cur === 'GHS' ? 'Before tax' : exact(t.profit * q.fx_rate, 'GHS')}</>} bad={t.profit < 0} /><Fig v={pct(t.margin)} n={<><b>Margin</b><br />Of what the client pays</>} bad={t.profit < 0} /></div>}
      </PageHead>
      {draft && <QuoteForm key={q.updated_at} action={saveQuotation} rates={ratesOf(settings)} {...(await formLists(q.officer_id))} back={here} q={{ ...q, currency: cur, lines }}
        after={<>{rates}<section className="card pad stack"><h2>Ready for the client?</h2><p className="small">Press “Mark as sent” first, then download the PDF and send it to the client by email or WhatsApp. Before that, the PDF says DRAFT. The tracker reminds you to follow up.</p>
          <div className="row">{q.price_total > 0 ? <Popover label="Mark as sent" title="Mark as sent" cls="btn pri">{form(markSent, <><Field label="Sent on" name="sent_on" type="date" defaultValue={today} required /><Field label="Follow up on" name="follow_up_on" type="date" defaultValue={inDays(3)} required hint="The tracker reminds the team on this day" /></>, 'Mark as sent')}</Popover> : <span className="muted">Add a line with a price first.</span>}<PdfButtons q={q} />{q.price_total > 0 && declined}{archive}</div></section></>} />}
      {!draft && <div className="grid-2">
        <section className="card pad stack"><h2>Tracking</h2><dl className="kv"><dt>Requested</dt><dd>{fmtDate(q.requested_on)}</dd><dt>Sent to the client</dt><dd>{fmtDate(q.sent_on)}</dd><dt>Valid until</dt><dd className={expired(q, today) ? 'late' : ''}>{fmtDate(q.valid_until)}</dd>
          <dt>Next follow-up</dt><dd>{fmtDate(q.follow_up_on)}</dd><dt>Answer</dt><dd>{q.decided_on ? `${q.status} on ${fmtDate(q.decided_on)}` : 'Not yet'}{q.decided_note && <div className="small muted">{q.decided_note}</div>}</dd><dt>Quotation officer</dt><dd>{(q.officer_id && names.get(q.officer_id)) || '—'}</dd></dl>
          {q.status === 'Sent' && <div className="row"><span className={next.cls === 'bad' ? 'late' : 'strong'}>{next.text}</span>{write && <FollowUp id={id} no={q.quote_no} back={here} today={today} cls="btn pri" />}</div>}</section>
        <section className="card pad stack"><h2>The job</h2><Job q={q} /></section></div>}
      {!draft && <section className="card"><div className="sec-head"><h2>Prices, and what we make</h2></div><Table excel={`Quotation ${q.quote_no} with cost`}>
        <thead><tr><th>Description</th><th>Unit</th><th className="r">Qty</th><th className="r">Our cost, each</th><th className="r">Client price, each</th><th className="r">Client pays</th><th className="r">We make</th><th className="r">Margin</th></tr></thead>
        <tbody>{lines.map((l, i) => { const s = lineSum(l, cur, q.fx_rate); return <tr key={i}><td className="wrap" {...x(l.d, { Supplier: l.s ?? null })}>{l.d}{l.s && <div className="xs muted">Rate from {l.s}</div>}</td><td>{l.unit ?? '—'}</td><td className="r" {...x(l.qty)}>{l.qty}</td><td className="r" {...x(l.cost, { 'Cost currency': l.cc })}>{l.cost == null ? <span className="late">Not filled in</span> : exact(l.cost, l.cc)}</td><td className="r" {...x(l.price, { Currency: cur })}>{exact(l.price, cur)}</td><td className="r" {...x(s.price)}>{exact(s.price, cur)}</td><td className="r" {...x(s.profit)}>{s.profit == null ? '—' : <b className={s.profit < 0 ? 'late' : ''}>{exact(s.profit, cur)}</b>}</td><td className="r">{s.profit == null || !s.price ? '—' : pct((s.profit / s.price) * 100)}</td></tr>; })}</tbody></Table></section>}
      {!draft && rates}
      {(calls.data?.length ?? 0) > 0 || q.status !== 'Draft' ? <section className="card"><div className="sec-head"><h2>Follow-ups</h2></div>
        {!calls.data?.length ? <Empty icon="report">No follow-up written down yet.</Empty> : <Table excel={`Follow-ups of ${q.quote_no}`}><thead><tr><th>Date</th><th>How</th><th>What the client said</th><th>Next follow-up</th><th>By</th></tr></thead>
          <tbody>{calls.data.map((c) => <tr key={c.id}><td {...x(c.done_on)}>{fmtDate(c.done_on)}</td><td>{c.how}</td><td className="wrap">{c.note}</td><td {...x(c.next_on)}>{fmtDate(c.next_on)}</td><td title={fmtDateTime(c.created_at)}>{(c.created_by && names.get(c.created_by)) || '—'}</td></tr>)}</tbody></Table>}</section> : null}
      {!draft && (q.terms || q.notes) && <div className="grid-2">{q.terms && <section className="card pad stack"><h2>Terms and conditions</h2><p className="pre small">{q.terms}</p></section>}{q.notes && <section className="card pad stack"><h2>Notes for the team</h2><p className="pre small">{q.notes}</p></section>}</div>}
    </>
  );
}
const Job = ({ q }: { q: Quotation }) => <dl className="kv">{([['Contact', q.contact], ['Email', q.email], ['Phone', q.phone], ['Service', q.service], ['From', q.route_from], ['To', q.route_to], ['Incoterm', incotermName(q.incoterm)], ['Cargo', q.cargo], ['Volume', q.volume]] as const).map(([a, b]) => <div key={a} style={{ display: 'contents' }}><dt>{a}</dt><dd>{b || '—'}</dd></div>)}{q.customer_id && <><dt>Customer</dt><dd><Link href={`/customers/${q.customer_id}`}>Open the customer</Link></dd></>}</dl>;
