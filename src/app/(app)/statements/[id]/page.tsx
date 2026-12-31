import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireMe } from '@/lib/auth';
import { db } from '@/lib/supabase/server';
import { isId, loadSettings, ok } from '@/lib/data';
import { BANDS } from '@/lib/aging';
import { canSeeBooks } from '@/lib/roles';
import { company } from '@/lib/waybill/parts';
import { sum } from '@/lib/metrics';
import { owedBy } from '@/lib/soa';
import { loadSoa } from '@/lib/soa-data';
import { count, exact, fmtDate } from '@/lib/format';
import { x } from '@/lib/cells';
import { CheckAll } from '@/components/CheckAll';
import { Back, Field, Popover } from '@/components/form';
import { Logo } from '@/components/Icon';
import { InvoiceActions } from '@/components/MoneyActions';
import { PrintButton } from '@/components/PrintButton';
import { SubmitButton } from '@/components/SubmitButton';
import { Table } from '@/components/Table';
import { Empty, Fig, PageHead } from '@/components/ui';
import { markPaid, takeBack } from '../actions';

export const metadata = { title: 'Statement of account' };

/** One customer: every invoice or invoiced file, what was paid and what is left. The paper version is for the customer. */
export default async function Statement(props: { params: Promise<{ id: string }>; searchParams: Promise<{ show?: string }> }) {
  const [{ id }, { show }] = [await props.params, await props.searchParams], me = await requireMe(), role = me.profile.role;
  if (!isId(id)) notFound();
  if (!canSeeBooks(role)) return <><PageHead art="invoice" title="Statement of account" /><section className="card"><Empty icon="lock">This page is only for the Managing Director.</Empty></section></>;
  const [{ data: c }, settings, all] = await Promise.all([db().from('customers').select('id, name, tin, address, contact_person, email').eq('id', id).maybeSingle().then(ok), loadSettings(), loadSoa()]);
  if (!c) notFound();
  const today = new Date().toISOString().slice(0, 10), every = show === 'all', here = `/statements/${id}`, back = every ? `${here}?show=all` : here, co = company(settings);
  const mine = all.lines.filter((l) => l.file.customer_id === id), lines = every ? mine : mine.filter((l) => l.left > 0), owed = owedBy(mine), noPrice = all.noPrice.filter((f) => f.customer_id === id);
  const files = new Map(mine.map((l) => [l.file.id, l.file])), recent = new Date(Date.now() - 90 * 864e5).toISOString().slice(0, 10);
  const got = [
    ...all.receipts.filter((r) => files.has(r.shipment_id)).map((r) => ({ key: r.id, on: r.received_on, file: files.get(r.shipment_id)!, no: null as string | null, amount: r.amount, currency: r.currency, ref: r.reference, receipt: true })),
    ...mine.flatMap((l) => l.invoice && l.invoice.amount_paid > 0 ? [{ key: l.key, on: l.invoice.paid_at?.slice(0, 10) ?? null, file: l.file, no: l.invoice.invoice_no, amount: l.invoice.amount_paid, currency: l.currency, ref: null, receipt: false }] : []),
  ].filter((p) => every || !p.on || p.on >= recent).sort((a, b) => (b.on ?? '9').localeCompare(a.on ?? '9'));
  const canTick = lines.some((l) => !l.invoice && l.left > 0);
  return (
    <>
      <div className="print-only letterhead"><Logo size={52} /><div><b>CONNEX AFRICA</b><span className="small">Clearing and forwarding{co.tin && ` · TIN ${co.tin}`}{co.reg_no && ` · Reg. no. ${co.reg_no}`}</span></div></div>
      <PageHead art="invoice" title="Statement of account" crumb={<Link className="no-print" href="/statements">All customers</Link>}
        sub={<div className="stack xs-gap"><b className="strong">{c.name}</b>{(c.address || c.tin) && <span className="small">{[c.address, c.tin && `TIN ${c.tin}`].filter(Boolean).join(' · ')}</span>}<span className="small">As at {fmtDate(today)}</span></div>}
        actions={<><nav className="seg" aria-label="Which lines"><Link href={here} className={every ? '' : 'on'} aria-current={every ? undefined : 'true'}>Not paid</Link><Link href={`${here}?show=all`} className={every ? 'on' : ''} aria-current={every ? 'true' : undefined}>Everything</Link></nav><PrintButton /><Link className="btn" href={`/customers/${id}`}>Customer</Link></>}>
        <div className="figs amounts">{owed.length ? owed.map((o) => <Fig key={o.currency} v={exact(o.total, o.currency)} n={<><b>Balance due in {o.currency}</b><br />{count(mine.filter((l) => l.left > 0 && l.currency === o.currency).length, 'unpaid line')}</>} />) : <Fig v={exact(0, 'GHS')} n={<><b>Balance due</b><br />Paid up</>} />}
          {owed.some((o) => o.currency !== 'GHS') && <div className="no-print stack"><Fig v={exact(sum(mine, (l) => l.left * l.fx_rate), 'GHS')} n={<><b>All of it in GHS</b><br />At the rate of each file</>} /></div>}</div>
      </PageHead>
      {noPrice.length > 0 && <div className="callout orange no-print"><div className="stack xs-gap"><strong>{count(noPrice.length, 'invoiced file')} without a price, so not on this statement</strong>
        <span className="row">{noPrice.map((f) => <Link key={f.id} className="mono" href={`/shipments/${f.id}?tab=money`}>{f.file_ref}</Link>)}</span></div></div>}
      <section className="card"><div className="sec-head"><h2>{every ? 'All invoices' : 'Invoices to pay'}</h2>{canTick && <span className="small muted no-print">Tick the files a customer paid in full, then press “Mark as paid”.</span>}</div>
        {!lines.length ? <Empty icon="report">{mine.length ? 'Nothing to pay. Press “Everything” to see what was paid.' : 'No invoiced files yet.'}</Empty> : <Table excel={`Statement of ${c.name}`}>
          <thead><tr>{canTick && <th className="no-print"><CheckAll /></th>}<th>Date</th><th>File · invoice</th><th>BL / AWB · cargo</th><th className="r">Amount</th><th className="r">Paid</th><th className="r">Balance</th><th className="r">Days</th><th className="no-print" /></tr></thead>
          <tbody>{lines.map((l) => (
            <tr key={l.key}>{canTick && <td className="no-print">{!l.invoice && l.left > 0 && <input type="checkbox" form="paid" name="ids" value={l.file.id} aria-label={`Tick ${l.file.file_ref}`} />}</td>}
              <td {...x(l.date)}>{fmtDate(l.date)}{l.dateIs !== 'Invoiced' && <div className="xs muted no-print">{l.dateIs}</div>}</td>
              <td {...x(l.file.file_ref, { Invoice: l.invoice?.invoice_no })}><Link className="mono" href={`/shipments/${l.file.id}?tab=money`}>{l.file.file_ref}</Link>{l.invoice && <div className="small">Invoice {l.invoice.invoice_no}</div>}</td>
              <td className="wrap" {...x(l.file.bl_or_awb_no, { Cargo: l.file.cargo_description })}><span className="mono">{l.file.bl_or_awb_no ?? '—'}</span>{l.file.cargo_description && <div className="xs muted">{l.file.cargo_description}</div>}</td>
              <td className="r" {...x(l.amount, { Currency: l.currency })}>{exact(l.amount, l.currency)}</td><td className="r" {...x(l.paid)}>{l.paid ? exact(l.paid, l.currency) : '—'}</td><td className="r" {...x(l.left)}><b>{exact(l.left, l.currency)}</b></td><td className="r">{l.left > 0 ? l.days : '—'}</td>
              <td className="no-print">{l.left > 0 && (l.invoice ? <InvoiceActions i={l.invoice} role={role} back={back} /> : <div className="actions-cell"><Popover label="Payment received" title={`Payment on ${l.file.file_ref}`}><form action={markPaid} className="stack"><input type="hidden" name="ids" value={l.file.id} /><Back to={back} />
                <Field label={`Amount received in ${l.currency}`} name="amount" type="number" min="0" defaultValue={l.left} required /><Field label="Date received" name="received_on" type="date" defaultValue={today} required /><Field label="Reference" name="reference" placeholder="Bank slip or cheque number" /><SubmitButton className="btn acc">Save the payment</SubmitButton></form></Popover></div>)}</td></tr>))}</tbody>
        </Table>}
        {canTick && <form id="paid" action={markPaid} className="row pad end no-print"><Back to={back} /><span className="strong">Ticked files:</span><Field label="Date received" name="received_on" type="date" defaultValue={today} required /><Field label="Reference" name="reference" placeholder="Bank slip or cheque number" /><SubmitButton className="btn pri">Mark as paid</SubmitButton></form>}
      </section>
      {owed.length > 0 && <section className="card"><div className="sec-head"><h2>Balance by age</h2></div><Table excel={false} keep><thead><tr><th>Currency</th>{BANDS.map((b) => <th key={b.key} className="r">{b.title}</th>)}<th className="r">Total due</th></tr></thead>
        <tbody>{owed.map((o) => <tr key={o.currency}><td>{o.currency}</td>{BANDS.map((b) => <td key={b.key} className="r">{o.bands[b.key] ? exact(o.bands[b.key], o.currency) : '—'}</td>)}<td className="r"><b>{exact(o.total, o.currency)}</b></td></tr>)}</tbody></Table></section>}
      {got.length > 0 && <section className="card"><div className="sec-head"><h2>Payments received</h2><span className="small muted">{every ? 'All' : 'Last 90 days'}</span></div><Table excel={`Payments of ${c.name}`}><thead><tr><th>Received</th><th>Our file</th><th>Invoice</th><th>Reference</th><th className="r">Amount</th><th className="no-print" /></tr></thead>
        <tbody>{got.map((p) => <tr key={p.key}><td {...x(p.on)}>{p.on ? fmtDate(p.on) : 'Part payment'}</td><td className="mono">{p.file.file_ref}</td><td className="mono">{p.no ?? '—'}</td><td className="wrap">{p.ref ?? '—'}</td><td className="r" {...x(p.amount, { Currency: p.currency })}>{exact(p.amount, p.currency)}</td>
          <td className="no-print">{p.receipt && <Popover label="Take back" title={`Take back the payment on ${p.file.file_ref}`}><form action={takeBack} className="stack"><input type="hidden" name="id" value={p.key} /><Back to={back} /><p>{exact(p.amount, p.currency)} counts as owed again. The change stays in the log.</p><SubmitButton className="btn acc">Take the payment back</SubmitButton></form></Popover>}</td></tr>)}</tbody></Table></section>}
      <p className="print-only small">Please tell us if you do not agree with this statement. If you have paid already, send us the proof of payment.</p>
    </>
  );
}
