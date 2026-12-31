import { paymentStep, cashStep, invoiceStep } from '@/app/actions';
import { Field, Popover, Back } from './form';
import { FileField } from './FileField';
import { canPay, canReceive, canReject, canWork, limitFor, type Role } from '@/lib/roles';
import { ratesOf } from '@/lib/metrics';
import type { Tables } from '@/lib/database.types';
import { SubmitButton } from '@/components/SubmitButton';

type PR = Pick<Tables<'payment_requests'>, 'id' | 'status' | 'amount' | 'currency' | 'fx_rate' | 'requested_by'>;
type CA = Pick<Tables<'cash_advances'>, 'id' | 'status' | 'amount' | 'officer_id' | 'approved_by'>;

function Hidden({ id, step, back }: { id: string; step: string; back: string }) {
  return <><input type="hidden" name="id" value={id} /><input type="hidden" name="step" value={step} /><Back to={back} /></>;
}

export function PaymentActions({ p, meId, role, settings, back }: { p: PR; meId: string; role: Role; settings: Record<string, unknown>; back: string }) {
  const limit = limitFor(settings, 'authority.payment_request', role);
  const mine = p.requested_by === meId;
  // The database checks the limit at the rate in Settings and at the rate on the request: the higher one counts.
  const within = limit === null || p.amount * Math.max(ratesOf(settings)[p.currency] ?? Infinity, p.fx_rate) <= limit;
  return (
    <div className="actions-cell">
      {p.status === 'Draft' && canWork(role, 'payments') && <form action={paymentStep}><Hidden id={p.id} step="submit" back={back} /><SubmitButton className="btn sm pri">Submit</SubmitButton></form>}
      {p.status === 'Submitted' && !mine && within && (limit === null || limit > 0) && (
        <form action={paymentStep}><Hidden id={p.id} step="approve" back={back} /><SubmitButton className="btn sm acc">Approve</SubmitButton></form>)}
      {p.status === 'Submitted' && !mine && !within && (limit ?? 0) > 0 && <span className="xs muted" title="Above your approval limit">Above your limit</span>}
      {p.status === 'Submitted' && mine && <span className="xs muted">Waiting for approval</span>}
      {p.status === 'Submitted' && !mine && canReject(role) && (
        <Popover label="Reject">
          <form action={paymentStep} className="stack"><Hidden id={p.id} step="reject" back={back} />
            <Field label="Reason" name="reason" required /><SubmitButton className="btn danger">Reject</SubmitButton></form>
        </Popover>)}
      {/* Asking and paying are two people. */}
      {p.status === 'Approved' && canPay(role) && mine && <span className="xs muted">Someone else must pay this</span>}
      {p.status === 'Approved' && canPay(role) && !mine && (
        <Popover label="Record payment" cls="btn sm acc">
          <form action={paymentStep} className="stack"><Hidden id={p.id} step="pay" back={back} />
            <Field label="Paid by (method)" name="payment_method" placeholder="Bank transfer, mobile money, cheque no." required />
            <SubmitButton className="btn acc">Mark paid</SubmitButton></form>
        </Popover>)}
      {p.status === 'Paid' && canWork(role, 'payments') && (
        <Popover label="Add receipt">
          <form action={paymentStep} className="stack"><Hidden id={p.id} step="receipt" back={back} />
            <FileField label="Receipt file" name="receipt" required />
            <SubmitButton className="btn pri">Save receipt</SubmitButton></form>
        </Popover>)}
    </div>
  );
}

export function CashActions({ c, meId, role, settings, back }: { c: CA; meId: string; role: Role; settings: Record<string, unknown>; back: string }) {
  const limit = limitFor(settings, 'authority.cash_advance', role);
  const canApprove = !c.approved_by && c.officer_id !== meId && (limit === null || (limit > 0 && c.amount <= limit));
  return (
    <div className="actions-cell">
      {c.status === 'Requested' && canApprove && <form action={cashStep}><Hidden id={c.id} step="approve" back={back} /><SubmitButton className="btn sm acc">Approve</SubmitButton></form>}
      {c.status === 'Requested' && c.approved_by && canPay(role) && <form action={cashStep}><Hidden id={c.id} step="issue" back={back} /><SubmitButton className="btn sm acc">Issue cash</SubmitButton></form>}
      {c.status === 'Requested' && !c.approved_by && !canApprove && <span className="xs muted">Waiting for approval</span>}
      {(c.status === 'Issued' || c.status === 'Overdue') && (c.officer_id === meId || canPay(role)) && (
        <Popover label="Retire" cls={c.status === 'Overdue' ? 'btn sm acc' : 'btn sm'}>
          <form action={cashStep} className="stack"><Hidden id={c.id} step="retire" back={back} />
            <Field label="Amount spent (GHS)" name="amount_spent" type="number" min="0" required />
            <Field label="Balance returned" name="balance_returned" type="number" min="0" hint="Leave empty: the rest of the advance" />
            <FileField label="Receipts (needed unless nothing was spent)" name="receipts" multiple />
            <SubmitButton className="btn acc">Retire advance</SubmitButton></form>
        </Popover>)}
    </div>
  );
}

export function InvoiceActions({ i, role, back, waiting }: { role: Role; i: Pick<Tables<'invoices'>, 'id' | 'status' | 'amount' | 'refund_amount' | 'amount_paid' | 'invoice_date' | 'due_date'>; back: string; waiting?: boolean }) {
  return (
    <div className="actions-cell">
      {i.status === 'Draft' && waiting && <span className="xs muted">Waiting for approval</span>}
      {i.status === 'Draft' && !waiting && canWork(role, 'invoices') && <form action={invoiceStep}><Hidden id={i.id} step="issue" back={back} /><SubmitButton className="btn sm pri">Issue</SubmitButton></form>}
      {i.status === 'Draft' && canWork(role, 'invoices') && (
        <Popover label="Edit">
          <form action={invoiceStep} className="stack"><Hidden id={i.id} step="edit" back={back} />
            <Field label="Our fee" name="fee" type="number" min="0" defaultValue={Math.round((i.amount - i.refund_amount) * 100) / 100} />
            <Field label="Charges the customer refunds" name="refund_amount" type="number" min="0" defaultValue={i.refund_amount} />
            <Field label="Date" name="invoice_date" type="date" defaultValue={i.invoice_date} />
            <Field label="Due" name="due_date" type="date" defaultValue={i.due_date} />
            {waiting && <p className="xs muted">A change takes back the request that is waiting.</p>}
            <SubmitButton className="btn pri">Save draft</SubmitButton></form>
        </Popover>)}
      {['Issued', 'Part-paid', 'Overdue'].includes(i.status) && canReceive(role) && (
        <Popover label="Payment received">
          <form action={invoiceStep} className="stack"><Hidden id={i.id} step="pay" back={back} />
            <Field label="Amount received" name="amount" type="number" min="0" defaultValue={i.amount - i.amount_paid} required />
            <SubmitButton className="btn acc">Save</SubmitButton></form>
        </Popover>)}
    </div>
  );
}
