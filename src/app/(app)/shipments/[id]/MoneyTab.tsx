import { createPaymentRequest, requestCash, addCostLine, updateCostLine, addInvoice } from '@/app/actions';
import { ENUMS, CURRENCIES } from '@/lib/constants';
import { fmtDate, fmtDateTime, money, relTime } from '@/lib/format';
import { Field, Select, Check, Popover, Back } from '@/components/form';
import { FileField } from '@/components/FileField';
import { Empty, Pill } from '@/components/ui';
import { PaymentActions, CashActions, InvoiceActions } from '@/components/MoneyActions';
import { canSeePrices, canWork } from '@/lib/roles';
import type { Ctx } from './data';
import { Table } from '@/components/Table';
import { SubmitButton } from '@/components/SubmitButton';

export function MoneyTab({ me, file, names, people, here, settings }: Ctx) {
  const s = file.s;
  const role = me.profile.role, clerk = !canSeePrices(role);
  const only = (area: 'payments' | 'costs' | 'invoices') => `stack ${canWork(role, area) ? '' : 'readonly'}`;
  const variance = Number(settings['cost_variance_pct'] ?? 10);
  const docs = file.docs.filter((d) => d.file_path).map((d) => ({ value: d.id, label: d.doc_type }));
  return (
    <>
      {!clerk && <section className={only('payments')}>
        <h2>Payment requests</h2>
        {file.pays.length === 0 ? <Empty icon="pay">No payments requested on this file.</Empty> : (
          <Table>
            <thead><tr><th>Payee</th><th className="r">Amount</th><th>Status</th><th>Deadline</th><th>Requested</th><th>Approved / paid</th><th /></tr></thead>
            <tbody>{file.pays.map((p) => (
              <tr key={p.id}>
                <td><b>{p.payee}</b><div className="xs muted">{p.payee_type}{p.consequence_if_late ? ` · if late: ${p.consequence_if_late}` : ''}</div></td>
                <td className="r">{money(p.amount, p.currency)}</td>
                <td><Pill v={p.status} />{p.priority !== 'Routine' && <div><Pill v={p.priority} /></div>}{p.rejected_reason && <div className="xs late">{p.rejected_reason}</div>}</td>
                <td className="small">{p.deadline ? <span className={p.deadline < new Date().toISOString() && !['Paid', 'Receipted'].includes(p.status) ? 'late' : ''}>{relTime(p.deadline)}</span> : '—'}</td>
                <td className="small">{names.get(p.requested_by ?? '') ?? '—'}<div className="xs muted">{fmtDateTime(p.requested_at)}</div></td>
                <td className="small">{p.approved_by ? <>{names.get(p.approved_by)}<div className="xs muted">{fmtDateTime(p.approved_at)}</div></> : '—'}{p.paid_at && <div className="xs">Paid {fmtDateTime(p.paid_at)}{p.payment_method ? ` · ${p.payment_method}` : ''}</div>}{p.receipt_doc_id && <div className="xs"><a href={`/files/${p.receipt_doc_id}`} target="_blank" rel="noreferrer">Receipt</a></div>}</td>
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
              <Select label="Currency" name="currency" options={CURRENCIES} defaultValue="GHS" />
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
          <Table>
            <thead><tr><th>Officer</th><th>Purpose</th><th className="r">Amount</th><th>Status</th><th>Retire by</th><th className="r">Spent / returned</th><th /></tr></thead>
            <tbody>{file.cash.map((c) => (
              <tr key={c.id}>
                <td>{names.get(c.officer_id)}</td><td className="wrap small">{c.purpose}</td><td className="r">{money(c.amount)}</td>
                <td><Pill v={c.status} />{c.approved_by && <div className="xs muted">Approved by {names.get(c.approved_by)}</div>}</td>
                <td className="small">{c.retire_due ? <span className={c.status === 'Overdue' ? 'late' : ''}>{fmtDateTime(c.retire_due)}</span> : '—'}</td>
                <td className="r">{c.amount_spent != null ? `${money(c.amount_spent)} / ${money(c.balance_returned)}` : '—'}</td>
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
          <Table>
            <thead><tr><th>Category</th><th className="r">Estimate</th><th className="r">Actual</th><th className="r">Variance</th><th>Bill to customer</th><th>Note</th><th /></tr></thead>
            <tbody>{file.costs.map((c) => {
              const over = c.estimated_amount && c.variance != null && Math.abs(c.variance) / c.estimated_amount * 100 > variance;
              return (
                <tr key={c.id}>
                  <td>{c.category}</td><td className="r">{money(c.estimated_amount)}</td><td className="r">{money(c.actual_amount)}</td>
                  <td className="r">{c.variance == null ? '—' : <span className={over ? 'late' : ''}>{c.variance > 0 ? '+' : ''}{money(c.variance)}</span>}</td>
                  <td>{c.billable_to_customer ? 'Yes' : 'No'}</td><td className="wrap small">{c.variance_note ?? '—'}</td>
                  <td><Popover label="Edit"><form action={updateCostLine} className="stack">
                    <input type="hidden" name="id" value={c.id} /><input type="hidden" name="shipment_id" value={s.id} /><Back to={here} />
                    <Field label="Estimate" name="estimated_amount" type="number" defaultValue={c.estimated_amount} />
                    <Field label="Actual" name="actual_amount" type="number" defaultValue={c.actual_amount} />
                    <Field label="Why it changed" name="variance_note" defaultValue={c.variance_note} />
                    <SubmitButton className="btn pri">Save</SubmitButton></form></Popover></td>
                </tr>);
            })}</tbody>
          </Table>)}
        <form action={addCostLine} className="card sunk pad row end">
          <input type="hidden" name="shipment_id" value={s.id} /><Back to={here} />
          <Select label="Category" name="category" options={ENUMS.cost} blank="Choose…" required />
          <Field label="Estimate (GHS)" name="estimated_amount" type="number" />
          <Field label="Actual (GHS)" name="actual_amount" type="number" />
          <Check label="Bill to customer" name="billable_to_customer" defaultChecked />
          <SubmitButton className="btn pri">Add cost</SubmitButton>
        </form>
      </section>}

      {!clerk && <section className={only('invoices')}>
        <h2>Customer invoices</h2>
        {file.invoices.length > 0 && (
          <Table>
            <thead><tr><th>Invoice</th><th>Date</th><th>Due</th><th className="r">Amount</th><th className="r">Paid</th><th>Status</th><th /></tr></thead>
            <tbody>{file.invoices.map((i) => (
              <tr key={i.id}>
                <td className="mono">{i.invoice_no}</td><td>{fmtDate(i.invoice_date)}</td><td>{fmtDate(i.due_date)}</td>
                <td className="r">{money(i.amount, i.currency)}</td><td className="r">{money(i.amount_paid, i.currency)}</td>
                <td><Pill v={i.status} /></td><td><InvoiceActions i={i} role={role} back={here} /></td>
              </tr>))}</tbody>
          </Table>)}
        <form action={addInvoice} className="card sunk pad row end">
          <input type="hidden" name="shipment_id" value={s.id} /><Back to={here} />
          <Field label="Invoice no." name="invoice_no" required />
          <Field label="Amount" name="amount" type="number" min="0" required defaultValue={s.quoted_amount} />
          <Select label="Currency" name="currency" options={CURRENCIES} defaultValue={s.currency} />
          <Field label="Date" name="invoice_date" type="date" defaultValue={new Date().toISOString().slice(0, 10)} />
          <Field label="Due" name="due_date" type="date" />
          <SubmitButton className="btn pri" name="issue" value="yes">Issue invoice</SubmitButton>
          <SubmitButton className="btn" name="issue" value="no">Save draft</SubmitButton>
        </form>
      </section>}
    </>
  );
}
