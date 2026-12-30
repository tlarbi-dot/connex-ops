import Link from 'next/link';
import { createPaymentRequest, requestCash, addCostLine, updateCostLine, addInvoice } from '@/app/actions';
import { ENUMS } from '@/lib/constants';
import { fmtDate, fmtDateTime, money, relTime } from '@/lib/format';
import { Field, Select, Check, Popover, Back } from '@/components/form';
import { FileField } from '@/components/FileField';
import { CurrencyRate } from '@/components/CurrencyRate';
import { ratesOf } from '@/lib/metrics';
import { Empty, InGhs, Pill } from '@/components/ui';
import { PaymentActions, CashActions, InvoiceActions } from '@/components/MoneyActions';
import { canSeePrices, canWork } from '@/lib/roles';
import type { Ctx } from './data';
import { LimitRequests } from '@/components/LimitRequests';
import { Icon } from '@/components/Icon';
import { Table } from '@/components/Table';
import { x, xMoney } from '@/lib/cells';
import { SubmitButton } from '@/components/SubmitButton';

export function MoneyTab({ me, file, names, people, here, settings }: Ctx) {
  const s = file.s, rates = ratesOf(settings);
  const role = me.profile.role, clerk = !canSeePrices(role);
  const only = (area: 'payments' | 'costs' | 'invoices') => `stack ${canWork(role, area) ? '' : 'readonly'}`;
  const variance = Number(settings['cost_variance_pct'] ?? 10);
  const docs = file.docs.filter((d) => d.file_path).map((d) => ({ value: d.id, label: d.doc_type }));
  const waiting = new Set(file.limits.filter((q) => q.status === 'Waiting').map((q) => q.invoice_id));
  return (
    <>
      {!clerk && file.limits.length > 0 && <section className="stack">
        <h2>Discounts, write-offs and credit above a limit</h2>
        <LimitRequests rows={file.limits} names={names} meId={me.profile.id} role={role} settings={settings} back={here} excel={`Approvals ${s.file_ref}`} where={false} />
      </section>}
      {!clerk && file.unpriced && <p className="callout"><Icon name="info" /><span><b>{file.unpriced}.</b> {file.unpriced === 'No price list' ? <>A discount on the quote cannot be checked for this customer. Finance or a manager can add a price list on the <Link href={`/customers/${s.customer_id}`}>customer page</Link>.</> : 'The price list counts containers, so a discount on the quote cannot be checked until this file has some.'}</span></p>}
      {!clerk && <section className={only('payments')}>
        <h2>Payment requests</h2>
        {file.pays.length === 0 ? <Empty icon="pay">No payments requested on this file.</Empty> : (
          <Table excel={`Payment requests ${s.file_ref}`}>
            <thead><tr><th>Payee</th><th className="r">Amount</th><th>Status</th><th>Deadline</th><th>Requested</th><th>Approved / paid</th><th /></tr></thead>
            <tbody>{file.pays.map((p) => (
              <tr key={p.id}>
                <td {...x(p.payee, { 'Payee type': p.payee_type, 'If late': p.consequence_if_late })}><b>{p.payee}</b><div className="xs muted">{p.payee_type}{p.consequence_if_late ? ` · if late: ${p.consequence_if_late}` : ''}</div></td>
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

      {!clerk && <section className={only('costs')}>
        <h2>Costs against estimate</h2>
        {file.costs.length > 0 && (
          <Table excel={`Costs ${s.file_ref}`}>
            <thead><tr><th>Category</th><th className="r">Estimate</th><th className="r">Actual</th><th className="r">Variance</th><th>Bill to customer</th><th>Note</th><th /></tr></thead>
            <tbody>{file.costs.map((c) => {
              const over = c.estimated_amount && c.variance != null && Math.abs(c.variance) / c.estimated_amount * 100 > variance;
              return (
                <tr key={c.id}>
                  <td>{c.category}</td><td className="r" {...x(c.estimated_amount, { Currency: c.currency, 'Exchange rate': c.fx_rate })}>{money(c.estimated_amount, c.currency)}{c.estimated_amount != null && <InGhs v={{ ...c, amount: c.estimated_amount }} />}</td><td className="r" {...x(c.actual_amount)}>{money(c.actual_amount, c.currency)}{c.actual_amount != null && <InGhs v={{ ...c, amount: c.actual_amount }} />}</td>
                  <td className="r" {...x(c.variance)}>{c.variance == null ? '—' : <span className={over ? 'late' : ''}>{c.variance > 0 ? '+' : ''}{money(c.variance, c.currency)}</span>}</td>
                  <td>{c.billable_to_customer ? 'Yes' : 'No'}</td><td className="wrap small">{c.variance_note ?? '—'}</td>
                  <td><Popover label="Edit"><form action={updateCostLine} className="stack">
                    <input type="hidden" name="id" value={c.id} /><input type="hidden" name="shipment_id" value={s.id} /><Back to={here} />
                    <CurrencyRate currency={c.currency} rate={c.fx_rate} rates={rates} />
                    <Field label="Estimate" name="estimated_amount" type="number" defaultValue={c.estimated_amount} />
                    <Field label="Actual" name="actual_amount" type="number" defaultValue={c.actual_amount} />
                    <Check label="Bill to customer" name="billable_to_customer" defaultChecked={c.billable_to_customer} />
                    <Field label="Why it changed" name="variance_note" defaultValue={c.variance_note} />
                    <SubmitButton className="btn pri">Save</SubmitButton></form></Popover></td>
                </tr>);
            })}</tbody>
          </Table>)}
        <form action={addCostLine} className="card sunk pad row end">
          <input type="hidden" name="shipment_id" value={s.id} /><Back to={here} />
          <Select label="Category" name="category" options={ENUMS.cost} blank="Choose…" required />
          <CurrencyRate currency="GHS" rates={rates} />
          <Field label="Estimate" name="estimated_amount" type="number" />
          <Field label="Actual" name="actual_amount" type="number" />
          <Check label="Bill to customer" name="billable_to_customer" defaultChecked />
          <SubmitButton className="btn pri">Add cost</SubmitButton>
        </form>
      </section>}

      {!clerk && <section className={only('invoices')}>
        <h2>Customer invoices</h2>
        {file.invoices.length > 0 && (
          <Table excel={`Invoices ${s.file_ref}`}>
            <thead><tr><th>Invoice</th><th>Date</th><th>Due</th><th className="r">Amount</th><th className="r">Paid</th><th>Status</th><th /></tr></thead>
            <tbody>{file.invoices.map((i) => (
              <tr key={i.id}>
                <td className="mono">{i.invoice_no}</td><td>{fmtDate(i.invoice_date)}</td><td>{fmtDate(i.due_date)}</td>
                <td className="r" {...xMoney(i.amount, i.currency, i.fx_rate)}>{money(i.amount, i.currency)}<InGhs v={i} /></td><td className="r" {...x(i.amount_paid)}>{money(i.amount_paid, i.currency)}</td>
                <td><Pill v={i.status} /></td><td><InvoiceActions i={i} role={role} back={here} waiting={waiting.has(i.id)} /></td>
              </tr>))}</tbody>
          </Table>)}
        <form action={addInvoice} className="card sunk pad row end">
          <input type="hidden" name="shipment_id" value={s.id} /><Back to={here} />
          <Field label="Invoice no." name="invoice_no" required />
          <Field label="Amount" name="amount" type="number" min="0" required defaultValue={s.quoted_amount} />
          <CurrencyRate currency={s.currency} rate={s.fx_rate} rates={rates} />
          <Field label="Date" name="invoice_date" type="date" defaultValue={new Date().toISOString().slice(0, 10)} />
          <Field label="Due" name="due_date" type="date" />
          <SubmitButton className="btn pri" name="issue" value="yes">Issue invoice</SubmitButton>
          <SubmitButton className="btn" name="issue" value="no">Save draft</SubmitButton>
        </form>
      </section>}
    </>
  );
}
