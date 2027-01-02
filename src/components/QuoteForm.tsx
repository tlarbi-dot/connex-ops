'use client';
import { useId, useMemo, useRef, useState, useTransition } from 'react';
import { unstable_rethrow } from 'next/navigation';
import { CURRENCIES } from '@/lib/constants';
import { exact } from '@/lib/format';
import { INCOTERMS, ITEMS, lineSum, MAX_LINES, pct, priceFor, SERVICES, totals, UNITS, type How, type Line } from '@/lib/quotation/parts';
import { Back, Field, Select } from './form';
import { Icon } from './Icon';

export interface Draft { id?: string; client: string; contact: string | null; email: string | null; phone: string | null; officer_id: string | null; requested_on: string; valid_until: string | null; service: string | null; route_from: string | null; route_to: string | null; incoterm: string | null; cargo: string | null; volume: string | null; currency: string; fx_rate: number; tax_pct: number; lines: Line[]; terms: string | null; notes: string | null }
export interface Client { name: string; contact_person: string | null; email: string | null; phone: string | null }
/** A line while it is typed: numbers are still text. */
interface Row { k: number; d: string; unit: string; qty: string; cost: string; cc: string; price: string; tx: boolean; s: string; r: string | null }
const n = (v: string) => { const x = Number(v.replace(/,/g, '')); return v.trim() !== '' && Number.isFinite(x) ? x : null; };

/**
 * The quotation officer's form. What we make on the quotation is worked out while typing.
 * It saves without the form action of React, so that nothing typed is lost when a save is refused or the internet drops.
 * after = what can be done with a saved quotation (download, mark as sent). Hidden while there are changes that are not saved.
 */
export function QuoteForm({ q, action, rates, clients, staff, suppliers, back, after }: { q: Draft; action: (fd: FormData) => Promise<{ error: string }>; rates: Record<string, number>; clients: Client[]; staff: { value: string; label: string }[]; suppliers: string[]; back: string; after?: React.ReactNode }) {
  const id = useId(), next = useRef(q.lines.length + 1), form = useRef<HTMLFormElement>(null);
  const empty = (cc: string): Row => ({ k: next.current++, d: '', unit: '', qty: '1', cost: '', cc, price: '', tx: true, s: '', r: null });
  const [rows, setRows] = useState<Row[]>(() => q.lines.length ? q.lines.map((l, k) => ({ k, d: l.d, unit: l.unit ?? '', qty: String(l.qty), cost: l.cost == null ? '' : String(l.cost), cc: l.cc, price: String(l.price), tx: l.tx, s: l.s ?? '', r: l.r ?? null })) : [{ k: 0, d: '', unit: '', qty: '1', cost: '', cc: q.currency, price: '', tx: true, s: '', r: null }]);
  const [cur, setCur] = useState(q.currency), [rate, setRate] = useState(String(q.fx_rate)), [tax, setTax] = useState(q.tax_pct ? String(q.tax_pct) : ''), [add, setAdd] = useState(''), [how, setHow] = useState<How>('margin');
  const [dirty, setDirty] = useState(false), [wrong, setWrong] = useState(''), [busy, start] = useTransition();
  const fx = cur === 'GHS' ? 1 : n(rate) || rates[cur] || 1, taxPct = Math.min(100, Math.max(0, n(tax) ?? 0));
  const typed = rows.map((r): Line => ({ d: r.d, qty: n(r.qty) ?? 0, price: n(r.price) ?? 0, cost: n(r.cost), cc: r.cc, cr: r.cc === cur ? fx : rates[r.cc] || 1, tx: r.tx }));
  const used = typed.filter((l, i) => l.d.trim() || rows[i]!.price || rows[i]!.cost), t = totals(used, cur, fx, taxPct), m = (v: number) => exact(v, cur);
  const byName = useMemo(() => new Map(clients.map((c) => [c.name.toLowerCase(), c])), [clients]);
  const set = (k: number, v: Partial<Row>) => { setRows((rs) => rs.map((r) => (r.k === k ? { ...r, ...v } : r))); setDirty(true); };

  /** A customer we know: fill in the contact boxes that are still empty. */
  const fill = (name: string) => {
    const c = byName.get(name.trim().toLowerCase()), f = form.current; if (!c || !f) return;
    for (const [box, v] of [['contact', c.contact_person], ['email', c.email], ['phone', c.phone]] as const) { const el = f.elements.namedItem(box); if (el instanceof HTMLInputElement && !el.value && v) el.value = v; }
  };
  /** Puts the same margin or markup on every line that has a cost. */
  const price = () => {
    const p = n(add); if (p == null || priceFor(1, p, how) == null) return;
    setRows((rs) => rs.map((r, i) => { const l = typed[i]!; return l.cost ? { ...r, price: String(priceFor(l.cost * (l.cc === cur ? 1 : l.cr / fx), p, how)) } : r; })); setDirty(true);
  };
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const fd = new FormData(e.currentTarget); setWrong('');
    start(async () => { try { setWrong((await action(fd)).error); } catch (err) { unstable_rethrow(err); setWrong('No answer: the internet dropped. Nothing you filled in is lost. Check that you are online and press the button again.'); } });
  };
  return (
    <>
      <form ref={form} onSubmit={submit} onInput={() => setDirty(true)} className="stack gap-lg">
        <Back to={back} />{q.id && <input type="hidden" name="id" value={q.id} />}
        <input type="hidden" name="lines" value={JSON.stringify(rows.map(({ k: _, ...r }) => r))} />
        <fieldset className="card stack"><legend className="h2">1. The client and the request</legend>
          <div className="grid-auto">
            <label className="fld"><span>Client<span className="late" title="Must be filled in"> *</span></span><input name="client" list={`${id}c`} defaultValue={q.client} required autoComplete="off" maxLength={200} onBlur={(e) => fill(e.target.value)} /><span className="stamp">Choose a customer, or type a new name</span></label>
            <Field label="Contact person" name="contact" defaultValue={q.contact} /><Field label="Email" name="email" type="email" defaultValue={q.email} /><Field label="Phone" name="phone" defaultValue={q.phone} />
            <Field label="Requested on" name="requested_on" type="date" defaultValue={q.requested_on} required /><Field label="Valid until" name="valid_until" type="date" defaultValue={q.valid_until} />
            <Select label="Quotation officer" name="officer_id" options={staff} defaultValue={q.officer_id} />
          </div><datalist id={`${id}c`}>{clients.map((c) => <option key={c.name} value={c.name} />)}</datalist></fieldset>
        <fieldset className="card stack"><legend className="h2">2. The job</legend>
          <div className="grid-auto">
            <label className="fld"><span>Service</span><input name="service" list={`${id}s`} defaultValue={q.service ?? ''} autoComplete="off" /></label>
            <Field label="From" name="route_from" defaultValue={q.route_from} placeholder="e.g. Shanghai" /><Field label="To" name="route_to" defaultValue={q.route_to} placeholder="e.g. Kumasi" />
            <Select label="Incoterm" name="incoterm" options={INCOTERMS} defaultValue={q.incoterm} blank="None" />
            <Field label="Cargo" name="cargo" defaultValue={q.cargo} /><Field label="Containers / volume" name="volume" defaultValue={q.volume} placeholder="e.g. 2 x 40 ft" />
          </div><datalist id={`${id}s`}>{SERVICES.map((v) => <option key={v} value={v} />)}</datalist></fieldset>
        <fieldset className="card stack"><legend className="h2">3. Prices, and what we make</legend>
          <div className="grid-auto">
            <label className="fld"><span>Currency for the client</span><select name="currency" value={cur} onChange={(e) => { const c = e.target.value; setRows((rs) => rs.map((r) => (r.cc === cur && !r.cost ? { ...r, cc: c } : r))); setCur(c); setRate(String(c === q.currency ? q.fx_rate : rates[c] ?? '')); }}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select></label>
            {cur !== 'GHS' && <label className="fld"><span>Exchange rate</span><input name="fx_rate" inputMode="decimal" value={rate} required onChange={(e) => setRate(e.target.value)} /><span className="stamp">GHS for 1 {cur}</span></label>}
            <label className="fld"><span>Tax %</span><input name="tax_pct" inputMode="decimal" value={tax} placeholder="0" onChange={(e) => setTax(e.target.value)} /><span className="stamp">Empty = no tax on the quotation</span></label>
          </div>
          <div className="qlines" role="group" aria-label="Lines of the quotation">
            <div className="qline qhead" aria-hidden="true"><span>Description, and who gave the rate</span><span>Unit</span><span>Qty</span><span>Our cost, each</span><span>Client price, each</span><span className="r">Client pays</span><span className="r">We make</span><span /></div>
            {rows.map((r, i) => { const s = lineSum(typed[i]!, cur, fx), mg = s.cost == null ? null : s.price > 0 ? ((s.price - s.cost) / s.price) * 100 : null, no = i + 1; return (
              <div key={r.k} className="qline">
                <div className="stack xs-gap"><label><span className="ql">Description</span><input className="input" aria-label={`Description, line ${no}`} list={`${id}i`} value={r.d} maxLength={300} autoComplete="off" onChange={(e) => set(r.k, { d: e.target.value })} /></label>
                  <input className="input qfrom" aria-label={`Supplier, line ${no}`} placeholder="Rate from (supplier)" list={`${id}p`} value={r.s} maxLength={200} autoComplete="off" onChange={(e) => set(r.k, { s: e.target.value, r: null })} /></div>
                <label><span className="ql">Unit</span><input className="input" aria-label={`Unit, line ${no}`} list={`${id}u`} value={r.unit} maxLength={30} autoComplete="off" onChange={(e) => set(r.k, { unit: e.target.value })} /></label>
                <label><span className="ql">Qty</span><input className="input r" aria-label={`Quantity, line ${no}`} inputMode="decimal" value={r.qty} onChange={(e) => set(r.k, { qty: e.target.value })} /></label>
                <div><span className="ql">Our cost, each</span><span className="qcost"><select className="input" aria-label={`Currency of our cost, line ${no}`} value={r.cc} onChange={(e) => set(r.k, { cc: e.target.value })}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select><input className="input r" aria-label={`Our cost, line ${no}`} inputMode="decimal" value={r.cost} onChange={(e) => set(r.k, { cost: e.target.value })} /></span></div>
                <label><span className="ql">Client price, each ({cur})</span><input className="input r" aria-label={`Client price, line ${no}`} inputMode="decimal" value={r.price} onChange={(e) => set(r.k, { price: e.target.value })} /></label>
                <div className="r"><span className="ql">Client pays</span>{m(s.price)}{taxPct > 0 && <label className="xs row nowrap end"><input type="checkbox" checked={r.tx} onChange={(e) => set(r.k, { tx: e.target.checked })} />Tax</label>}</div>
                <div className="r"><span className="ql">We make</span>{s.profit == null ? <span className="muted">{s.price ? 'No cost yet' : '—'}</span> : <span className={s.profit < 0 ? 'late' : ''}>{m(s.profit)}{mg != null && <span className="xs muted qpct">{pct(mg)}</span>}</span>}</div>
                <button type="button" className="btn quiet icon" aria-label={`Remove line ${no}`} disabled={rows.length === 1} onClick={() => { setRows((rs) => rs.filter((x) => x.k !== r.k)); setDirty(true); }}><Icon name="x" size={18} /></button>
              </div>); })}
          </div>
          <datalist id={`${id}i`}>{ITEMS.map((v) => <option key={v} value={v} />)}</datalist><datalist id={`${id}p`}>{suppliers.map((v) => <option key={v} value={v} />)}</datalist><datalist id={`${id}u`}>{UNITS.map((v) => <option key={v} value={v} />)}</datalist>
          <div className="row"><button type="button" className="btn" disabled={rows.length >= MAX_LINES} onClick={() => { setRows((rs) => [...rs, empty(cur)]); setDirty(true); }}><Icon name="plus" size={18} />Add a line</button>
            <span className="row qmark"><span className="small">Set every price for a</span><select className="input" aria-label="Margin or markup" value={how} onInput={(e) => e.stopPropagation()} onChange={(e) => setHow(e.target.value as How)}><option value="margin">margin of</option><option value="markup">markup on our cost of</option></select><label className="row small nowrap"><input className="input r" aria-label="Margin in percent" inputMode="decimal" value={add} onInput={(e) => e.stopPropagation()} onChange={(e) => setAdd(e.target.value)} />%</label><button type="button" className="btn sm" disabled={n(add) == null || priceFor(1, n(add)!, how) == null} onClick={price}>Fill in the prices</button></span></div>
          <div className="qsum" aria-live="polite">
            <div><span>Client pays{taxPct > 0 ? ', before tax' : ''}</span><b>{m(t.price)}</b>{taxPct > 0 && <small>{m(t.total)} with tax</small>}</div>
            <div><span>Our cost</span><b>{m(t.cost)}</b></div>
            <div className={t.profit < 0 ? 'bad' : 'good'}><span>{t.profit < 0 ? 'We lose' : 'We make'}</span><b>{m(Math.abs(t.profit))}</b>{cur !== 'GHS' && <small>{exact(Math.abs(t.profit) * fx, 'GHS')}</small>}</div>
            <div className={t.profit < 0 ? 'bad' : 'good'}><span>Margin</span><b>{pct(t.margin)}</b><small>of what the client pays</small></div>
          </div>
          {t.unknown > 0 && t.price > 0 && <p className="callout orange">{t.unknown === 1 ? 'One line has' : `${t.unknown} lines have`} no cost yet, so the real profit is lower than shown.</p>}
          <p className="small muted">The client never sees our cost, the supplier, the profit or the margin. They are not on the PDF. {q.id ? 'Rates from suppliers are further down this page, where one button puts them on these lines.' : 'To work from rates of suppliers, leave the lines empty and save. Then add the rates at the bottom of the page.'}</p></fieldset>
        <fieldset className="card stack"><legend className="h2">4. Words on the quotation</legend>
          <Field label="Terms and conditions" name="terms" type="textarea" defaultValue={q.terms} hint="Printed on the quotation. A new quotation starts with the terms of the last one." />
          <Field label="Notes for the team" name="notes" type="textarea" defaultValue={q.notes} hint="Never printed" /></fieldset>
        {wrong && <p className="callout red" role="alert">{wrong}</p>}
        <div className="row end"><button type="submit" className="btn pri write" disabled={busy} aria-busy={busy || undefined}>{busy ? 'Saving…' : 'Save the quotation'}</button></div>
      </form>
      {after && (dirty ? <p className="callout orange">You have changes that are not saved. Save the quotation first; then you can download it or mark it as sent.</p> : after)}
    </>
  );
}
