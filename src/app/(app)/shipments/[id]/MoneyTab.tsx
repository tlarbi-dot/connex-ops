import Link from 'next/link';
import { createPaymentRequest, requestCash, addInvoice } from '@/app/actions';
import { COSTS, ENUMS } from '@/lib/constants';
import { exact, fmtDate, fmtDateTime, money, relTime } from '@/lib/format';
import { Field, Select, Popover, Back } from '@/components/form';
import { FileField } from '@/components/FileField';
import { CurrencyRate } from '@/components/CurrencyRate';
import { ratesOf } from '@/lib/metrics';
import { Empty, InGhs, Pill } from '@/components/ui';
import { PaymentActions, CashActions, InvoiceActions } from '@/components/MoneyActions';
import { canSeePrices, canWork } from '@/lib/roles';
import { ledger } from '@/lib/ledger';
import { billing, feeOn } from '@/lib/billing';
import { InvoiceBoxes } from '@/components/InvoiceBoxes';
import { CostLedger, Financials, lineName } from './Accounts';
import type { Ctx } from './data';
import { LimitRequests } from '@/components/LimitRequests';
import { Icon } from '@/components/Icon';
import { Table } from '@/components/Table';
import { x, xMoney } from '@/lib/cells';
import { SubmitButton } from '@/components/SubmitButton';

export function MoneyTab({ me, file, names, people, here, settings }: Ctx) {
  const s = file.s, rates = ratesOf(settings);
  const role = me.profile.role, clerk = !canSeePrices(role);
  const only = (area: 'payments' | 'invoices') => `stack ${canWork(role, area) ? '' : 'readonly'}`;
  const variance = Number(settings['cost_variance_pct'] ?? 10);
  const docs = file.docs.filter((d) => d.file_path).map((d) => ({ value: d.id, label: d.doc_type }));
  const waiting = new Set(file.limits.filter((q) => q.status === 'Waiting').map((q) => q.invoice_id));
  const terms = { vat: billing(settings).vat, pct: (s.customers as { disbursement_pct?: number | null } | null)?.disbursement_pct ?? null };
  const b = ledger(s, file.costs, file.pays, file.invoices, terms), books = { b, s, role, here, terms };
  // Only what is really billed to us; an expected amount can still change.
  const toRefund = Math.round((b.refunded.actual - b.refunded.billed) * 100) / 100;
  const cost = new Map(b.lines.map((l) => [l.id, l])), open = b.lines.filter((l) => !l.waiting.length && !l.paid_on && l.left > 0);
  return (
    <>
      {!clerk && file.limits.length > 0 && <section className="stack">
        <h2>Discounts, write-offs and credit above a limit</h2>
        <LimitRequests rows={file.limits} names={names} meId={me.profile.id} role={role} settings={settings} back={here} excel={`Approvals ${s.file_ref}`} where={false} />
      </section>}
      {!clerk && file.unpriced && <p className="callout"><Icon name="info" /><span><b>{file.unpriced}.</b> {file.unpriced === 'No price list' ? <>A discount on the quote cannot be checked for this customer. Finance or a manager can add a price list on the <Link href={`/customers/${s.customer_id}`}>customer page</Link>.</> : 'The price list counts containers, so a discount on the quote cannot be checked until this file has some.'}</span></p>}
      {!clerk && <Financials {...books} />}

      {!clerk && <CostLedger {...books} meId={me.profile.id} rates={rates} names={names} variance={variance} docs={docs} />}

      {!clerk && <section className={only('invoices')}>
        <h2>Revenue: customer invoices</h2>
        {file.invoices.length > 0 && (
          <Table excel={`Invoices ${s.file_ref}`}>
            <thead><tr><th>Invoice</th><th>Date</th><th>Due</th><th className="r">Outlay</th><th className="r">Our fees</th><th className="r">Disbursement fee</th><th className="r">VAT</th><th className="r">Total</th><th className="r">Received</th><th>Status</th><th /></tr></thead>
            <tbody>{file.invoices.map((i) => (
              <tr key={i.id}>
                <td className="mono">{i.invoice_no}</td><td>{fmtDate(i.invoice_date)}</td><td>{fmtDate(i.due_date)}</td>
                {[i.refund_amount, feeOn(i), i.disbursement_fee, i.vat_amount].map((v, n) => <td key={n} className="r" {...x(v)}>{v ? exact(v, i.currency) : '—'}</td>)}
                <td className="r" {...xMoney(i.amount, i.currency, i.fx_rate)}><b>{exact(i.amount, i.currency)}</b><InGhs v={i} /></td><td className="r" {...x(i.amount_paid)}>{exact(i.amount_paid, i.currency)}</td>
                <td><Pill v={i.status} /></td><td><InvoiceActions terms={terms} i={i} role={role} back={here} waiting={waiting.has(i.id)} /></td>
              </tr>))}</tbody>
          </Table>)}
        <form action={addInvoice} className="card sunk pad row end">
          <input type="hidden" name="shipment_id" value={s.id} /><Back to={here} />
          <Field label="Invoice no." name="invoice_no" required />
          <InvoiceBoxes fee={b.fee.notInvoiced || null} outlay={toRefund > 0.005 ? toRefund : null} terms={terms} outlayHint="Bills booked, not invoiced yet" />
          <CurrencyRate currency={s.currency} rate={s.fx_rate} rates={rates} />
          <Field label="Date" name="invoice_date" type="date" defaultValue={new Date().toISOString().slice(0, 10)} />
          <Field label="Due" name="due_date" type="date" />
          <SubmitButton className="btn pri" name="issue" value="yes">Issue invoice</SubmitButton>
          <SubmitButton className="btn" name="issue" value="no">Save draft</SubmitButton>
        </form>
      </section>}

      {!clerk && <section className={only('payments')}>
        <h2>Payment requests</h2>
        {file.pays.length === 0 ? <Empty icon="pay">No payments requested on this file.</Empty> : (
          <Table excel={`Payment requests ${s.file_ref}`}>
            <thead><tr><th>Payee</th><th className="r">Amount</th><th>Status</th><th>Deadline</th><th>Requested</th><th>Approved / paid</th><th /></tr></thead>
            <tbody>{file.pays.map((p) => (
              <tr key={p.id}>
                <td {...x(p.payee, { 'Payee type': p.payee_type, 'Cost line': cost.has(p.cost_line_id ?? '') ? lineName(cost.get(p.cost_line_id!)!) : null, 'If late': p.consequence_if_late })}><b>{p.payee}</b><div className="xs muted">{p.payee_type}{p.consequence_if_late ? ` · if late: ${p.consequence_if_late}` : ''}</div>{cost.get(p.cost_line_id ?? '') && <div className="xs muted">Cost: {lineName(cost.get(p.cost_line_id!)!)}</div>}</td>
                <td className="r" {...xMoney(p.amount, p.currency, p.fx_rate)}>{money(p.amount, p.currency)}<InGhs v={p} /></td>
                <td {...x(p.status, { Priority: p.priority, 'Reason rejected': p.rejected_reason })}><Pill v={p.status} />{p.priority !== 'Routine' && <div><Pill v={p.priority} /></div>}{p.rejected_reason && <div className="xs late">{p.rejected_reason}</div>}</td>
                <td className="small" {...x(p.deadline)}>{p.deadline ? <span className={p.deadline < new Date().toISOString() && !['Paid', 'Receipted'].includes(p.status) ? 'late' : ''}>{relTime(p.deadline)}</span> : '—'}</td>
                <td className="small" {...x(names.get(p.requested_by ?? ''), { 'Requested on': p.requested_at })}>{names.get(p.requested_by ?? '') ?? '—'}<div className="xs muted">{fmtDateTime(p.requested_at)}</div></td>
                <td className="small" {...x(names.get(p.approved_by ?? ''), { 'Approved on': p.approved_at, 'Paid on': p.paid_at, 'Paid by': p.payment_method })}>{p.approved_by ? <>{names.get(p.approved_by)}<div className="xs muted">{fmtDateTime(p.approved_at)}</div></> : '—'}{p.paid_at && <div className="xs">Paid {fmtDateTime(p.paid_at)}{p.payment_method ? ` · ${p.payment_method}` : ''}</div>}{p.receipt_doc_id && <div className="xs"><a href={`/files/${p.receipt_doc_id}`} target="_blank" rel="noreferrer">Receipt</a></div>}</td>
                <td><PaymentActions p={p} meId={me.profile.id} role={role} settings={settings} back={here} /></td>
              </tr>))}</tbody>
          </Table>
        )}
        <details className="card pad">
          <summary>Request a payment</summary>
          <form action={createPaymentRequest} className="stack">
            <input type="hidden" name="shipment_id" value={s.id} /><Back to={here} />
            <div className="form-grid">
              <label className="fld"><span>Cost line<span className="late" title="Must be filled in"> *</span></span>
                <select name="cost" required defaultValue=""><option value="">Choose…</option>
                  {open.length > 0 && <optgroup label="Booked, still to pay">{open.map((l) => <option key={l.id} value={`line:${l.id}`}>{lineName(l)}, {exact(l.left, l.currency)}{l.supplier ? `, ${l.supplier}` : ''}</option>)}</optgroup>}
                  <optgroup label="New cost">{COSTS.map((c) => <option key={c.value} value={`new:${c.value}`}>{c.label}</option>)}</optgroup></select></label>
              <Field label="Payee" name="payee" required placeholder="e.g. MSC Ghana" />
              <Select label="Payee type" name="payee_type" options={ENUMS.payee} blank="Choose…" required />
              <Field label="Amount" name="amount" type="number" min="0" required />
              <CurrencyRate currency="GHS" rates={rates} />
              <Field label="Deadline" name="deadline" type="datetime-local" />
              <Select label="Priority" name="priority" options={ENUMS.priority} defaultValue="Routine" />
              <Field label="What happens if it is late" name="consequence_if_late" placeholder="e.g. Demurrage from Friday" />
              <Select label="Supporting document" name="supporting_doc_id" options={docs} blank="None" />
              <FileField label="Or upload one" name="supporting_file" folder={s.id} />
            </div>
            <div className="row"><SubmitButton className="btn acc" name="submit" value="yes">Submit for approval</SubmitButton><SubmitButton className="btn" name="submit" value="no">Save as draft</SubmitButton></div>
          </form>
        </details>
      </section>}

      <section className="stack">
        <h2>{clerk ? 'My cash advances on this file' : 'Cash advances to officers'}</h2>
        {file.cash.length === 0 ? <p className="small muted">None on this file.</p> : (
          <Table excel={`Cash advances ${s.file_ref}`}>
            <thead><tr><th>Officer</th><th>Purpose</th><th className="r">Amount</th><th>Status</th><th>Retire by</th><th className="r">Spent / returned</th><th /></tr></thead>
            <tbody>{file.cash.map((c) => (
              <tr key={c.id}>
                <td>{names.get(c.officer_id)}</td><td className="wrap small">{c.purpose}</td><td className="r" {...x(c.amount)}>{money(c.amount)}</td>
                <td {...x(c.status, { 'Approved by': names.get(c.approved_by ?? '') })}><Pill v={c.status} />{c.approved_by && <div className="xs muted">Approved by {names.get(c.approved_by)}</div>}</td>
                <td className="small">{c.retire_due ? <span className={c.status === 'Overdue' ? 'late' : ''}>{fmtDateTime(c.retire_due)}</span> : '—'}</td>
                <td className="r" {...x(c.amount_spent, { Returned: c.balance_returned })}>{c.amount_spent != null ? `${money(c.amount_spent)} / ${money(c.balance_returned)}` : '—'}</td>
                <td><CashActions c={c} meId={me.profile.id} role={role} settings={settings} back={here} /></td>
              </tr>))}</tbody>
          </Table>
        )}
        {(canWork(role, 'cash') || clerk) && <Popover label="Request cash" cls="btn">
          <form action={requestCash} className="stack">
            <input type="hidden" name="shipment_id" value={s.id} /><Back to={here} />
            {!clerk && <Select label="Officer" name="officer_id" options={people} defaultValue={me.profile.id} />}
            <Field label="Amount (GHS)" name="amount" type="number" min="0" required />
            <Field label="Purpose" name="purpose" required />
            <SubmitButton className="btn acc">Request</SubmitButton>
          </form>
        </Popover>}
      </section>
    </>
  );
}
