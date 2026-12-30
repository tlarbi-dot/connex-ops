import Link from 'next/link';
import { decideLimit } from '@/app/actions';
import type { LimitRequest } from '@/lib/data';
import { x } from '@/lib/cells';
import { fmtDate, fmtDateTime, money } from '@/lib/format';
import { canDecide, canReject, type Role } from '@/lib/roles';
import { Back, Field, Popover } from './form';
import { SubmitButton } from './SubmitButton';
import { Table } from './Table';
import { Pill } from './ui';

const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;
type Values = { quoted_amount?: number | null; amount?: number; currency?: string; due_date?: string | null; credit_terms_days?: number; category?: string; status?: string };

/** What was asked, in plain words: what it is about, the old and the new value, and how far it goes. */
export function describe(q: LimitRequest) {
  const o = q.old_value as Values, n = q.new_value as Values, inv = q.invoices?.invoice_no ?? 'Invoice';
  const amount = (v?: number | null, c?: string) => (v == null ? '—' : money(v, c));
  switch (q.kind) {
    case 'Quote': return { what: 'Discount on the quote', from: amount(o.quoted_amount, o.currency), to: amount(n.quoted_amount, n.currency), size: `${q.measure}% below the price list` };
    case 'Invoice': return { what: `Discount on invoice ${inv}`, from: n.status ? 'Draft' : amount(o.amount, o.currency), to: `${n.status ? 'Issue at ' : ''}${amount(n.amount, n.currency)}`, size: `Invoiced ${q.measure}% below the quote` };
    case 'Due date': return { what: `Later due date on invoice ${inv}`, from: n.status ? 'Draft' : fmtDate(o.due_date), to: `Due ${fmtDate(n.due_date)}`, size: `${days(q.measure)} more than the customer’s terms` };
    case 'Write-off': return { what: `Do not bill: ${n.category ?? 'cost'}`, from: 'Billed to the customer', to: `${amount(n.amount, n.currency)} not billed`, size: `${money(q.measure)} not billed on this file` };
    default: return { what: 'Longer credit', from: days(o.credit_terms_days ?? 0), to: days(n.credit_terms_days ?? 0), size: `${days(q.measure)} more credit` };
  }
}

function Decide({ q, meId, role, settings, back }: { q: LimitRequest; meId: string; role: Role; settings: Record<string, unknown>; back: string }) {
  const hidden = (step: string) => <><input type="hidden" name="id" value={q.id} /><input type="hidden" name="step" value={step} /><Back to={back} /></>;
  if (q.status !== 'Waiting') return null;
  if (q.requested_by === meId) return <div className="actions-cell"><form action={decideLimit}>{hidden('withdraw')}<SubmitButton className="btn sm">Withdraw</SubmitButton></form></div>;
  const may = canDecide(q, meId, role, settings);
  return (
    <div className="actions-cell">
      {may ? <form action={decideLimit}>{hidden('approve')}<SubmitButton className="btn sm acc">Approve</SubmitButton></form>
        : <span className="xs muted">{canReject(role) ? 'Above your limit' : 'Waiting for approval'}</span>}
      {canReject(role) && (
        <Popover label="Reject">
          <form action={decideLimit} className="stack">{hidden('reject')}<Field label="Reason" name="reason" required /><SubmitButton className="btn danger">Reject</SubmitButton></form>
        </Popover>)}
    </div>
  );
}

/** Discounts, write-offs and extra credit that wait for somebody with a higher limit, or were answered. */
export function LimitRequests({ rows, names, meId, role, settings, back, excel, where = true }: {
  rows: LimitRequest[]; names: Map<string, string>; meId: string; role: Role; settings: Record<string, unknown>; back: string; excel: string; where?: boolean;
}) {
  // A list where everything waits needs no column that says so.
  const status = rows.some((q) => q.status !== 'Waiting');
  return (
    <Table excel={excel}>
      <thead><tr><th>Request</th>{where && <th>File or customer</th>}<th>Now</th><th>Asked for</th><th>Asked by</th>{status && <th>Status</th>}<th /></tr></thead>
      <tbody>{rows.map((q) => {
        const d = describe(q);
        return (
          <tr key={q.id}>
            <td {...x(d.what, { 'How far': d.size })}><b>{d.what}</b><div className={`xs ${q.status === 'Waiting' ? 'late' : 'muted'}`}>{d.size}</div></td>
            {where && <td {...x(q.shipments?.file_ref, { Customer: q.customers?.name })}>
              {q.shipment_id ? <><Link className="mono" href={`/shipments/${q.shipment_id}?tab=money`}>{q.shipments?.file_ref}</Link><div className="xs muted">{q.customers?.name}</div></> : <Link href={`/customers/${q.customer_id}`}>{q.customers?.name}</Link>}</td>}
            <td>{d.from}</td><td><b>{d.to}</b></td>
            <td className="small" {...x(names.get(q.requested_by ?? ''), { 'Asked on': q.created_at })}>{names.get(q.requested_by ?? '') ?? '—'}<div className="xs muted">{fmtDateTime(q.created_at)}</div></td>
            {status && <td className="wrap" {...x(q.status, { 'Answered by': names.get(q.decided_by ?? ''), 'Answered on': q.decided_at, Reason: q.reason })}><Pill v={q.status} />{q.decided_by && <div className="xs muted">{names.get(q.decided_by)} · {fmtDateTime(q.decided_at)}</div>}{q.reason && <div className="xs">{q.reason}</div>}</td>}
            <td><Decide q={q} meId={meId} role={role} settings={settings} back={back} /></td>
          </tr>);
      })}</tbody>
    </Table>
  );
}
