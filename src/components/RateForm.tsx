'use client';
import { useId, useState, useTransition } from 'react';
import { unstable_rethrow } from 'next/navigation';
import { CURRENCIES } from '@/lib/constants';
import { exact } from '@/lib/format';
import { INCOTERMS, KINDS, MAX_LINES, RATE_ITEMS, UNITS, type RateLine } from '@/lib/quotation/parts';
import { Back, Field, Select } from './form';
import { Icon } from './Icon';

export interface RateDraft { id?: string; quotation_id: string; supplier: string; status: string; asked_on: string; received_on: string | null; valid_until: string | null; incoterm: string | null; transit: string | null; currency: string; lines: RateLine[]; notes: string | null }
interface Row { k: number; d: string; unit: string; qty: string; cost: string }
const n = (v: string) => { const x = Number(v.replace(/,/g, '')); return Number.isFinite(x) ? x : 0; };

/** Who was asked for a rate, and what they charge. A refused save keeps everything that was typed. */
export function RateForm({ r, action, suppliers, today, back }: { r: RateDraft; action: (fd: FormData) => Promise<{ error: string }>; suppliers: { name: string; about: string }[]; today: string; back: string }) {
  const id = useId();
  const [rows, setRows] = useState<Row[]>(() => (r.lines.length ? r.lines : [{ d: '', qty: 1, cost: null, unit: null }]).map((l, k) => ({ k, d: l.d, unit: l.unit ?? '', qty: String(l.qty), cost: l.cost == null ? '' : String(l.cost) })));
  const [next, setNext] = useState(rows.length), [name, setName] = useState(r.supplier), [status, setStatus] = useState(r.status), [cur, setCur] = useState(r.currency), [wrong, setWrong] = useState(''), [busy, start] = useTransition();
  const known = suppliers.find((s) => s.name.toLowerCase() === name.trim().toLowerCase()), sum = (x: Row) => Math.round(n(x.qty) * n(x.cost) * 100) / 100;
  const set = (k: number, v: Partial<Row>) => setRows((rs) => rs.map((x) => (x.k === k ? { ...x, ...v } : x)));
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const fd = new FormData(e.currentTarget); setWrong('');
    start(async () => { try { setWrong((await action(fd)).error); } catch (err) { unstable_rethrow(err); setWrong('No answer: the internet dropped. Nothing you filled in is lost. Check that you are online and press the button again.'); } });
  };
  return (
    <form onSubmit={submit} className="stack gap-lg">
      <Back to={back} />{r.id && <input type="hidden" name="id" value={r.id} />}<input type="hidden" name="quotation_id" value={r.quotation_id} /><input type="hidden" name="lines" value={JSON.stringify(rows.map(({ k: _, ...x }) => x))} />
      <fieldset className="card stack"><legend className="h2">1. Who gives the rate</legend>
        <div className="grid-auto">
          <label className="fld"><span>Supplier<span className="late" title="Must be filled in"> *</span></span><input name="supplier" list={`${id}s`} value={name} required autoComplete="off" maxLength={200} onChange={(e) => setName(e.target.value)} /><span className="stamp">{known ? known.about || 'On your list' : name.trim() ? 'New: fill in the contact, and it is added to your list' : 'A person or a company. Choose one, or type a new name'}</span></label>
          {name.trim() && !known && <><Select label="Company or individual" name="kind" options={KINDS} defaultValue="Company" /><Field label="Country" name="country" placeholder="e.g. China" /><Field label="Contact person" name="contact" /><Field label="Email" name="email" type="email" /><Field label="Phone or WhatsApp" name="phone" /></>}
        </div><datalist id={`${id}s`}>{suppliers.map((s) => <option key={s.name} value={s.name} />)}</datalist>
        <div className="grid-auto">
          <Field label="Asked on" name="asked_on" type="date" defaultValue={r.asked_on} required />
          <label className="fld"><span>Their answer</span><select name="status" value={status} onChange={(e) => setStatus(e.target.value)}><option value="Waiting">Still waiting</option><option value="Received">They sent a rate</option><option value="No rate">They gave no rate</option></select></label>
          {status !== 'Waiting' && <Field label="Answered on" name="received_on" type="date" defaultValue={r.received_on ?? today} required />}
        </div></fieldset>
      <fieldset className="card stack" style={status === 'Received' ? undefined : { display: 'none' }}><legend className="h2">2. What they charge us</legend>
        <div className="grid-auto">
          <label className="fld"><span>Currency</span><select name="currency" value={cur} onChange={(e) => setCur(e.target.value)}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select></label>
          <Select label="Incoterm" name="incoterm" options={INCOTERMS} defaultValue={r.incoterm} blank="None" />
          <Field label="Rate valid until" name="valid_until" type="date" defaultValue={r.valid_until} /><Field label="Transit time" name="transit" defaultValue={r.transit} placeholder="e.g. 35 days" />
        </div>
        <div className="qlines" role="group" aria-label="Lines of the rate">
          <div className="qline rline qhead" aria-hidden="true"><span>Description</span><span>Unit</span><span>Qty</span><span>Cost, each</span><span className="r">Total</span><span /></div>
          {rows.map((x, i) => <div key={x.k} className="qline rline">
            <label><span className="ql">Description</span><input className="input" aria-label={`Description, line ${i + 1}`} list={`${id}i`} value={x.d} maxLength={300} autoComplete="off" onChange={(e) => set(x.k, { d: e.target.value })} /></label>
            <label><span className="ql">Unit</span><input className="input" aria-label={`Unit, line ${i + 1}`} list={`${id}u`} value={x.unit} maxLength={30} autoComplete="off" onChange={(e) => set(x.k, { unit: e.target.value })} /></label>
            <label><span className="ql">Qty</span><input className="input r" aria-label={`Quantity, line ${i + 1}`} inputMode="decimal" value={x.qty} onChange={(e) => set(x.k, { qty: e.target.value })} /></label>
            <label><span className="ql">Cost, each ({cur})</span><input className="input r" aria-label={`Cost, line ${i + 1}`} inputMode="decimal" value={x.cost} onChange={(e) => set(x.k, { cost: e.target.value })} /></label>
            <div className="r"><span className="ql">Total</span>{exact(sum(x), cur)}</div>
            <button type="button" className="btn quiet icon" aria-label={`Remove line ${i + 1}`} disabled={rows.length === 1} onClick={() => setRows((rs) => rs.filter((y) => y.k !== x.k))}><Icon name="x" size={18} /></button></div>)}
        </div>
        <datalist id={`${id}i`}>{RATE_ITEMS.map((v) => <option key={v} value={v} />)}</datalist><datalist id={`${id}u`}>{UNITS.map((v) => <option key={v} value={v} />)}</datalist>
        <div className="row"><button type="button" className="btn" disabled={rows.length >= MAX_LINES} onClick={() => { setRows((rs) => [...rs, { k: next, d: '', unit: '', qty: '1', cost: '' }]); setNext(next + 1); }}><Icon name="plus" size={18} />Add a line</button><b className="qmark" aria-live="polite">Total {exact(rows.reduce((a, x) => a + sum(x), 0), cur)}</b></div></fieldset>
      <fieldset className="card stack"><legend className="h2">{status === 'Received' ? '3' : '2'}. Notes</legend><Field label="Notes for the team" name="notes" type="textarea" defaultValue={r.notes} placeholder="e.g. Pick-up within 50 km is included" hint="The client never sees this" /></fieldset>
      {wrong && <p className="callout red" role="alert">{wrong}</p>}
      <div className="row end"><button type="submit" className="btn pri write" disabled={busy} aria-busy={busy || undefined}>{busy ? 'Saving…' : 'Save the rate'}</button></div>
    </form>
  );
}
