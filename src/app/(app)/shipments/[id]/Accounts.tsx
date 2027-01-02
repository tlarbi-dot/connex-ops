import Link from 'next/link';
import { addCostLine, updateCostLine, costStep, createPaymentRequest, saveFees } from '@/app/actions';
import { COSTS, ENUMS, costName, payeeOf } from '@/lib/constants';
import { count, exact, fmtDate, money } from '@/lib/format';
import { Field, Select, Check, Popover, Back } from '@/components/form';
import { FileField } from '@/components/FileField';
import { CurrencyRate } from '@/components/CurrencyRate';
import { SubmitButton } from '@/components/SubmitButton';
import { Table } from '@/components/Table';
import { Empty, InGhs, Pill } from '@/components/ui';
import { FEES, feesOf, type Terms } from '@/lib/billing';
import { canFill, canPay, canWork, type Role } from '@/lib/roles';
import { x } from '@/lib/cells';
import type { costLine, ledger } from '@/lib/ledger';
import type { Tables } from '@/lib/database.types';

type Books = ReturnType<typeof ledger<Tables<'cost_lines'>>>;
type Line = ReturnType<typeof costLine<Tables<'cost_lines'>>>;
type File = Pick<Tables<'shipments'>, 'id' | 'file_ref' | 'currency' | 'fx_rate' | 'quoted_amount' | 'price_manual' | 'fee_lines' | 'customer_id'>;
interface Props { terms: Terms; b: Books; s: File; role: Role; meId: string; here: string; rates: Record<string, number>; names: Map<string, string>; variance: number; docs: { value: string; label: string }[] }

export const lineName = (l: { category: string; description: string | null }) => (l.category === 'Other' && l.description ? l.description : costName(l.category));

/** What the file earns and costs: the accounts of one shipment. */
export function Financials({ b, s, role, here, terms }: Pick<Props, 'b' | 's' | 'role' | 'here' | 'terms'>) {
  const m = (v: number | null) => exact(v, s.currency);
  const cell = (v: number | null, cls = '') => <td className={`r ${cls}`} {...x(v)}>{v ? m(v) : '—'}</td>;
  const sign = (v: number) => (v < 0 ? 'late' : '');
  const tile = (name: string, v: number, note: React.ReactNode, cls = '') => (
    <div className="card pad sum"><dt>{name}</dt><dd className={cls}>{m(v)}</dd>{s.currency !== 'GHS' && <dd className="xs muted">{exact(v * s.fx_rate)}</dd>}<dd className="small muted">{note}</dd></div>);
  // One amount without a split starts as one fee, to divide.
  const now = b.split.length ? b.split : s.quoted_amount ? [{ n: 'Our fee', a: s.quoted_amount }] : feesOf(s.fee_lines), others = now.filter((f) => !FEES.includes(f.n));
  const expectedOwn = b.own.rows.length ? b.own.expected : b.planned ?? 0;
  const rows = (g: Books['own']) => g.rows.map((r) => <tr key={r.category}><td>{costName(r.category)}</td>{cell(r.expected)}{cell(r.actual)}{cell(r.accrued)}{cell(r.total)}</tr>);
  const head = (t: string) => <tr className="group"><td><b>{t}</b></td><td /><td /><td /><td /></tr>;
  return (
    <section className="stack" id="financials">
      <div className="row between"><div><h2>File financials</h2><p className="small muted">In {s.currency}{s.currency !== 'GHS' && `, 1 ${s.currency} = GH₵${s.fx_rate}`}. Accrued: agreed or expected, but no invoice or bill yet.</p></div>
        {canFill(role, 'quoted_amount') && canWork(role, 'file') && <Popover label={s.quoted_amount == null ? 'Enter our fees' : 'Change our fees'} cls="btn">
          <form action={saveFees} className="stack"><input type="hidden" name="id" value={s.id} /><Back to={here} />
            <p className="small muted">In {s.currency}, without VAT. Leave out duty and other outlay: the app adds the disbursement fee and {terms.vat}% VAT by itself.</p>
            {FEES.map((n, i) => <Field key={n} label={n} name={`fee_${i}`} type="number" min="0" defaultValue={now.find((f) => f.n === n)?.a} />)}
            {[0, 1, 2].map((i) => <div key={i} className="form-grid"><Field label="Another fee" name={`name_${i}`} defaultValue={others[i]?.n} placeholder="Name" /><Field label="Amount" name={`other_${i}`} type="number" min="0" defaultValue={others[i]?.a} /></div>)}
            <p className="small muted">The sum is “Quoted to customer” in File details.</p>
            <SubmitButton className="btn acc">Save our fees</SubmitButton></form>
        </Popover>}</div>
      <dl className="sums">
        {tile('Our inlay (revenue)', b.revenue, b.fee.accrued > 0 ? `${m(b.fee.accrued)} not invoiced yet` : b.revenue ? 'Invoiced, without VAT' : 'No fee entered yet')}
        {tile('Our own costs', b.cost, b.planned != null ? 'Planned. Nothing booked yet' : b.own.accrued > 0 ? `${m(b.own.accrued)} still accrued` : count(b.own.rows.length, 'cost line'))}
        {tile('Profit', b.profit, b.margin === null ? 'No revenue yet' : `${b.margin.toFixed(1)}% of our revenue`, sign(b.profit))}
        {tile('Accrued costs', b.accrued, 'Expected, no bill yet')}
        {tile('Bills to pay', b.toPay, 'Billed to us, not paid')}
        {tile('Customer owes us', b.owed, b.refunded.toBill > 0.005 ? `Plus ${m(b.refunded.toBill)} outlay to invoice` : 'On issued invoices')}
      </dl>
      <div className="statement"><Table excel={`Financials ${s.file_ref}`} keep label="File financials">
        <thead><tr><th>{s.currency}</th><th className="r">Expected</th><th className="r">Actual</th><th className="r">Accrued</th><th className="r">Total</th></tr></thead>
        <tbody>
          {head('Inlay: our income, without VAT')}
          {b.split.length > 1 && b.split.map((f) => <tr key={f.n}><td className="muted">{f.n}</td>{cell(f.a, 'muted')}<td /><td /><td /></tr>)}
          <tr><td>{b.split.length === 1 ? b.split[0]!.n : 'Our fees'}</td>{cell(b.fees.expected)}{cell(b.fees.billed)}{cell(b.fees.accrued)}{cell(b.fees.total)}</tr>
          <tr><td>Disbursement fee{terms.pct ? `, ${terms.pct}% of the outlay` : ''}{!terms.pct && !b.disbursement.total && <span className="small muted"> (no % agreed: set it on the <Link href={`/customers/${s.customer_id}`}>customer page</Link>)</span>}</td>{cell(b.disbursement.expected)}{cell(b.disbursement.billed)}{cell(b.disbursement.accrued)}{cell(b.disbursement.total)}</tr>
          <tr className="total"><td>Total inlay</td>{cell(b.fee.expected)}{cell(b.fee.billed)}{cell(b.fee.accrued)}{cell(b.revenue)}</tr>
          {head('Our own costs')}
          {b.own.rows.length ? rows(b.own) : <tr><td>{b.planned != null ? 'Planned cost (price list, register or File details)' : 'None booked'}</td>{cell(b.planned)}{cell(0)}{cell(b.planned)}{cell(b.planned)}</tr>}
          {b.own.rows.length > 1 && <tr className="total"><td>Total own costs</td>{cell(b.own.expected)}{cell(b.own.actual)}{cell(b.own.accrued)}{cell(b.own.total)}</tr>}
          <tr className="total grand"><td>Profit</td>{[(b.fee.expected ?? 0) - expectedOwn, b.fee.billed - b.own.actual, b.fee.accrued - (b.own.rows.length ? b.own.accrued : b.planned ?? 0), b.profit].map((v, i) => <td key={i} className={`r ${sign(v)}`} {...x(Math.round(v * 100) / 100)}>{m(v)}</td>)}</tr>
          {b.refunded.rows.length > 0 && <>
            {head('Outlay: paid for the customer, billed at cost, no VAT')}
            {rows(b.refunded)}
            <tr className="total"><td>Total outlay</td>{cell(b.refunded.expected)}{cell(b.refunded.actual)}{cell(b.refunded.accrued)}{cell(b.refunded.total)}</tr>
            <tr><td>On issued invoices</td><td /><td /><td />{cell(b.refunded.billed)}</tr>
            <tr className="total"><td>{b.refunded.toBill < 0 ? 'Invoiced more than booked' : 'Still to invoice'}</td><td /><td /><td />{cell(Math.abs(b.refunded.toBill), b.refunded.toBill < 0 ? 'late' : '')}</tr>
          </>}
        </tbody>
      </Table></div>
      {b.refunded.rows.length > 0 && <p className="small muted">Outlay comes back on the invoice, so it is not part of the profit.</p>}
      {b.bill && b.bill.all.total > 0 && <><div><h3>What the customer pays</h3><p className="small muted">Outlay at cost, then our fees with {terms.vat}% VAT.</p></div>
        <div className="statement" id="bill"><Table excel={`Bill ${s.file_ref}`} keep label="What the customer pays">
          <thead><tr><th>{s.currency}</th><th className="r">Invoiced</th><th className="r">Still to invoice</th><th className="r">Total</th></tr></thead>
          <tbody>
            {([['Outlay, no VAT', b.bill.outlay], ['Our fees', b.bill.fee], [`Disbursement fee${terms.pct ? `, ${terms.pct}% of the outlay` : ''}`, b.bill.disbursement], [`VAT ${terms.vat}% on our fees${terms.pct ? ' and the disbursement fee' : ''}`, b.bill.vat]] as const).map(([n, r]) => <tr key={n}><td>{n}</td>{cell(r.done)}{cell(r.left)}{cell(r.total)}</tr>)}
            <tr className="total grand"><td>Customer pays</td>{cell(b.bill.all.done)}{cell(b.bill.all.left)}{cell(b.bill.all.total)}</tr>
          </tbody></Table></div></>}
      {b.planned == null && b.own.rows.length === 0 && b.revenue > 0 && <p className="small muted">No own cost is known for this file, so the profit looks better than it is.</p>}
      {b.fee.billed > 0 && b.fee.notInvoiced > 0.005 && b.fee.accrued === 0 && <p className="small muted">{m(b.fee.notInvoiced)} of the agreed fee is not on an issued invoice. The revenue above counts what is invoiced.</p>}
    </section>);
}

/** The boxes of one cost, to book it and to change it. */
function CostFields({ l, rates, clear }: { l?: Line; rates: Record<string, number>; clear?: boolean }) {
  return (<>
    <Select label="Cost line" name="category" options={COSTS} blank={clear ? 'Choose…' : undefined} defaultValue={l?.category} required />
    <Field label="Description" name="description" defaultValue={l?.description} placeholder="Needed for Others" />
    <Field label="Paid to" name="supplier" defaultValue={l?.supplier} placeholder="e.g. MSC Ghana" />
    <Field label="Bill or receipt no." name="bill_no" defaultValue={l?.bill_no} />
    <Field label="Date" name="booked_on" type="date" defaultValue={l?.booked_on ?? new Date().toISOString().slice(0, 10)} />
    <CurrencyRate currency={l?.currency ?? 'GHS'} rate={l?.fx_rate} rates={rates} />
    <Field label="Expected amount" name="estimated_amount" type="number" defaultValue={l?.estimated_amount} hint="Before the bill comes" />
    <Field label="Actual amount" name="actual_amount" type="number" defaultValue={l?.actual_amount} hint="What the bill says" />
  </>);
}

/** Every cost of the file, one row each: expected, actual, paid and still to pay. */
export function CostLedger({ b, s, role, meId, here, rates, names, variance, docs }: Props) {
  const may = canWork(role, 'costs'), ids = (l: Line) => <><input type="hidden" name="id" value={l.id} /><input type="hidden" name="shipment_id" value={s.id} /><Back to={here} /></>;
  const step = (l: Line, name: string) => <>{ids(l)}<input type="hidden" name="step" value={name} /></>;
  return (
    <section className={`stack ${may ? '' : 'readonly'}`} id="costs">
      <div><h2>Costs</h2><p className="small muted">Book every cost here as outlay: when you expect it, or when the bill comes. A payment request books its cost by itself.</p></div>
      {b.lines.length === 0 ? <Empty icon="cash">No costs booked on this file.</Empty> : (
        <Table excel={`Costs ${s.file_ref}`}>
          <thead><tr><th>Cost line</th><th>Charged to</th><th className="r">Expected</th><th className="r">Actual</th><th className="r">Paid</th><th className="r">Still to pay</th><th>Status</th><th /></tr></thead>
          <tbody>{b.lines.map((l) => {
            const over = l.estimated_amount && l.variance != null && (Math.abs(l.variance) / l.estimated_amount) * 100 > variance;
            const m = (v: number | null) => exact(v, l.currency), asked = l.waiting.find((p) => p.status !== 'Draft') ?? l.waiting[0];
            return (
              <tr key={l.id}>
                <td className="wrap" {...x(lineName(l), { 'Cost line name': costName(l.category), Date: l.booked_on, 'Paid to': l.supplier, 'Bill no.': l.bill_no, Note: l.variance_note, 'Booked by': names.get(l.created_by ?? '') })}><b>{lineName(l)}</b>
                  <div className="xs muted">{fmtDate(l.booked_on)}{asked && ` · payment request ${asked.status.toLowerCase()}`}</div>
                  {(l.supplier || l.bill_no || (l.description && l.category !== 'Other')) && <div className="xs muted">{[l.category !== 'Other' && l.description, l.supplier !== l.description && l.supplier, l.bill_no && `Bill ${l.bill_no}`].filter(Boolean).join(' · ')}</div>}
                  {l.variance_note && <div className="xs muted">{l.variance_note}</div>}</td>
                <td {...x(l.billable_to_customer ? 'Outlay: the customer pays it back' : 'Our own cost')}>{l.billable_to_customer ? 'Customer (outlay)' : <b>Connex</b>}</td>
                <td className="r" {...x(l.estimated_amount, { Currency: l.currency, 'Exchange rate': l.fx_rate })}>{m(l.estimated_amount)}</td>
                <td className="r" {...x(l.actual_amount, { Difference: l.variance })}>{m(l.actual_amount)}{l.actual_amount != null && <InGhs v={{ ...l, amount: l.actual_amount }} />}{!!l.variance && <div className={`xs ${over ? 'late' : 'muted'}`}>{exact(Math.abs(l.variance), l.currency)} {l.variance > 0 ? 'more' : 'less'}</div>}</td>
                <td className="r" {...x(l.paid, { 'Paid on': l.paid_on, 'How it was paid': l.paid_how, 'Payment recorded by': names.get(l.paid_by ?? '') })}>{l.paid ? m(l.paid) : '—'}{l.paid_on && <div className="xs muted">{fmtDate(l.paid_on)}<br />{l.paid_how}</div>}</td>
                <td className="r" {...x(l.left)}>{l.left ? m(l.left) : '—'}</td>
                <td {...x(l.state)}><Pill v={l.state} /></td>
                <td>{may && <div className="actions-cell">
                  {l.left > 0 && !l.waiting.length && !l.paid_on && canWork(role, 'payments') && <Popover label="Request payment" cls="btn sm acc" title={`Pay ${lineName(l)}`}>
                    <form action={createPaymentRequest} className="stack">
                      <input type="hidden" name="shipment_id" value={s.id} /><input type="hidden" name="cost" value={`line:${l.id}`} /><Back to={here} />
                      <Field label="Payee" name="payee" required defaultValue={l.supplier} />
                      <Select label="Payee type" name="payee_type" options={ENUMS.payee} defaultValue={payeeOf(l.category)} required />
                      <Field label="Amount" name="amount" type="number" min="0" required defaultValue={l.left} hint={l.actual_amount == null ? 'From the expected amount. Type what the bill says' : undefined} />
                      <CurrencyRate currency={l.currency} rate={l.fx_rate} rates={rates} />
                      <Field label="Deadline" name="deadline" type="datetime-local" />
                      <Select label="Priority" name="priority" options={ENUMS.priority} defaultValue="Routine" />
                      <Select label="Supporting document" name="supporting_doc_id" options={docs} blank="None" />
                      <FileField label="Or upload one" name="supporting_file" folder={s.id} />
                      <SubmitButton className="btn acc" name="submit" value="yes">Submit for approval</SubmitButton></form>
                  </Popover>}
                  <Popover label="Edit" title={lineName(l)}><form action={updateCostLine} className="stack">{ids(l)}
                    <CostFields l={l} rates={rates} />
                    <Check label="Outlay: the customer pays it back" name="billable_to_customer" defaultChecked={l.billable_to_customer} />
                    <Field label="Note, or why it changed" name="variance_note" defaultValue={l.variance_note} />
                    <SubmitButton className="btn pri">Save</SubmitButton></form>
                    {canPay(role) && l.paid_on && <form action={costStep} className="stack gap-top">{step(l, 'unpay')}<SubmitButton className="btn">Take the payment back</SubmitButton></form>}
                    {!l.paid && !l.waiting.some((p) => p.status !== 'Draft') && <form action={costStep} className="stack gap-top">{step(l, 'remove')}<SubmitButton className="btn danger">Remove this cost</SubmitButton></form>}
                  </Popover>
                  {canPay(role) && l.created_by !== meId && !l.requested && !l.paid_on && l.due !== 0 && <Popover label="Mark paid" title={`${lineName(l)}: already paid`}>
                    <form action={costStep} className="stack">{step(l, 'pay')}
                      <p className="small muted">Only for a cost paid without a payment request, for example from a cash advance.</p>
                      <Field label="Paid on" name="paid_on" type="date" required defaultValue={new Date().toISOString().slice(0, 10)} />
                      <Field label="How it was paid" name="paid_how" required placeholder="Cash advance, bank transfer, cheque no." />
                      <SubmitButton className="btn acc">Mark {money(l.due, l.currency)} as paid</SubmitButton></form>
                  </Popover>}
                </div>}</td>
              </tr>);
          })}</tbody>
        </Table>)}
      <form action={addCostLine} className="card sunk pad stack">
        <h3>Book a cost</h3>
        <input type="hidden" name="shipment_id" value={s.id} /><Back to={here} />
        <div className="form-grid"><CostFields rates={rates} clear /></div>
        <Check label="Outlay: the customer pays it back (untick only for a cost of Connex itself)" name="billable_to_customer" defaultChecked />
        <div className="row"><SubmitButton className="btn pri">Book cost</SubmitButton></div>
      </form>
    </section>);
}
