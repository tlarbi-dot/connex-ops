import Link from 'next/link';
import { requireMe } from '@/lib/auth';
import { db } from '@/lib/supabase/server';
import { every, invoiceLate, invoiceStatus, ok, loadSettings, staffMap, LIMIT_REQUEST } from '@/lib/data';
import { canSeePrices, limitFor } from '@/lib/roles';
import { fmtDate, fmtDateTime, isPast, money, relTime } from '@/lib/format';
import { InvoiceActions, PaymentActions } from '@/components/MoneyActions';
import { LimitRequests } from '@/components/LimitRequests';
import { InGhs, PageHead, Pair, Empty, Pill } from '@/components/ui';
import { Table } from '@/components/Table';
import { x, xMoney } from '@/lib/cells';

export const metadata = { title: 'Payments' };

const GROUPS = [
  { s: 'Submitted', h: 'Payments waiting for approval' },
  { s: 'Approved', h: 'Approved, to be paid' },
  { s: 'Paid', h: 'Paid, receipt missing' },
  { s: 'Draft', h: 'Drafts' },
] as const;

export default async function PaymentsPage() {
  const me = await requireMe();
  if (!canSeePrices(me.profile.role)) return <><PageHead art="pay" title="Payments" /><section className="card"><Empty icon="lock">Payments are for the office. Your own cash is under Cash advances.</Empty></section></>;
  const sb = db();
  const [pays, invs, settings, names, waiting, answered] = ok(await Promise.all([
    every((a, b) => sb.from('payment_requests').select('*, shipments(file_ref, customers(name))').eq('archived', false).in('status', ['Draft', 'Submitted', 'Approved', 'Paid']).order('deadline', { nullsFirst: false }).order('id').range(a, b)),
    every((a, b) => sb.from('invoices').select('*, shipments(file_ref, customers(name))').eq('archived', false).in('status', ['Issued', 'Part-paid', 'Overdue']).order('due_date', { nullsFirst: false }).order('id').range(a, b)),
    loadSettings(), staffMap(),
    every((a, b) => sb.from('limit_requests').select(LIMIT_REQUEST).eq('status', 'Waiting').order('created_at').order('id').range(a, b)),
    every((a, b) => sb.from('limit_requests').select(LIMIT_REQUEST).in('status', ['Approved', 'Rejected']).gte('decided_at', new Date(Date.now() - 7 * 864e5).toISOString()).order('decided_at', { ascending: false }).order('id').range(a, b)),
  ]));
  const limit = limitFor(settings, 'authority.payment_request', me.profile.role);
  const show = { names, meId: me.profile.id, role: me.profile.role, settings, back: '/payments' };
  return (
    <>
      <PageHead art="pay" title="Payments" sub={<>Your limit for payments: {limit === null ? 'no limit' : limit > 0 ? money(limit) : 'you cannot approve payments'}</>} actions={<Pair of="money" on="/payments" />} />
      <section className="card" id="limits">
        <div className="sec-head"><h2>Discounts, write-offs and credit waiting for approval</h2><span className={`pill ${waiting.length ? 'warn' : 'mute'}`}>{waiting.length}</span></div>
        {!waiting.length ? <p className="pad small muted">Nothing here. A change above somebody’s limit waits here and does not count until it is approved.</p>
          : <LimitRequests rows={waiting} {...show} excel="Discounts, write-offs and credit, waiting" />}
      </section>
      {GROUPS.map((g) => {
        const list = pays.filter((p) => p.status === g.s);
        return (
          <section key={g.s} className="card">
            <div className="sec-head"><h2>{g.h}</h2><span className="pill mute">{list.length}</span></div>
            {list.length === 0 ? <p className="pad small muted">Nothing here.</p> : (
              <Table excel={`Payments, ${g.h.toLowerCase()}`}>
                <thead><tr><th>Payee</th><th>Deadline</th><th className="r">Amount</th><th>File</th><th>Priority · if late</th><th>Requested by</th><th /></tr></thead>
                <tbody>{list.map((p) => (
                  <tr key={p.id}>
                    <td {...x(p.payee, { 'Payee type': p.payee_type })}><b>{p.payee}</b><div className="xs muted">{p.payee_type}</div></td>
                    <td {...x(p.deadline)}>{p.deadline ? <><span className={g.s !== 'Paid' && isPast(p.deadline) ? 'late' : ''}>{relTime(p.deadline)}</span><div className="xs muted">{fmtDateTime(p.deadline)}</div></> : '—'}</td>
                    <td className="r" {...xMoney(p.amount, p.currency, p.fx_rate)}>{money(p.amount, p.currency)}<InGhs v={p} /></td>
                    <td {...x(p.shipments?.file_ref, { Customer: p.shipments?.customers?.name })}><Link className="mono" href={`/shipments/${p.shipment_id}?tab=money`}>{p.shipments?.file_ref}</Link><div className="xs muted">{p.shipments?.customers?.name}</div></td>
                    <td className="wrap" {...x(p.priority, { 'If late': p.consequence_if_late })}><Pill v={p.priority} /><div className="small">{p.consequence_if_late}</div></td>
                    <td className="small">{names.get(p.requested_by ?? '') ?? '—'}</td>
                    <td><PaymentActions p={p} meId={me.profile.id} role={me.profile.role} settings={settings} back="/payments" /></td>
                  </tr>))}</tbody>
              </Table>)}
          </section>);
      })}
      {answered.length > 0 && (
        <section className="card">
          <div className="sec-head"><h2>Discounts, write-offs and credit answered in the last 7 days</h2><span className="pill mute">{answered.length}</span></div>
          <LimitRequests rows={answered} {...show} excel="Discounts, write-offs and credit, answered" />
        </section>)}
      <section className="card" id="invoices">
        <div className="sec-head"><h2>Customers owe us</h2><span className="pill mute">{invs.length ?? 0}</span></div>
        {!invs.length ? <Empty icon="report">No unpaid invoices.</Empty> : (
          <Table excel="Customers owe us">
            <thead><tr><th>Invoice</th><th>Customer</th><th>File</th><th>Due</th><th className="r">Amount</th><th className="r">Still owed</th><th>Status</th><th /></tr></thead>
            <tbody>{invs.map((i) => ({ ...i, status: invoiceStatus(i), late: invoiceLate(i, settings) })).map((i) => (
              <tr key={i.id}><td className="mono">{i.invoice_no}</td><td>{i.shipments?.customers?.name}</td><td><Link className="mono" href={`/shipments/${i.shipment_id}?tab=money`}>{i.shipments?.file_ref}</Link></td>
                <td>{fmtDate(i.due_date)}</td><td className="r" {...xMoney(i.amount, i.currency, i.fx_rate)}>{money(i.amount, i.currency)}<InGhs v={i} /></td><td className="r" {...x(i.amount - i.amount_paid)}>{money(i.amount - i.amount_paid, i.currency)}</td><td>{i.late ? <Pill cls={i.late.cls}>Overdue {i.late.days} {i.late.days === 1 ? 'day' : 'days'}</Pill> : <Pill v={i.status} />}</td>
                <td><InvoiceActions i={i} role={me.profile.role} back="/payments" /></td></tr>))}</tbody>
          </Table>)}
      </section>
    </>
  );
}
