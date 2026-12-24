'use client';
import { useState } from 'react';
import { count } from '@/lib/format';
import Link from 'next/link';
import { finishImport, importRows, registerKnown, type ImportResult } from '@/app/register-actions';
import { cardFor, readRegister, type Register } from '@/lib/register';
import { nameScore } from '@/lib/intake/match';

const STEP = 20;

export function ImportRegister() {
  const [reg, setReg] = useState<(Register & { file: string; isNew: number; newCustomers: string[] }) | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const [done, setDone] = useState<ImportResult | null>(null);

  async function open(file?: File) {
    setErr(''); setReg(null); setDone(null);
    if (!file) return;
    setBusy('Reading the workbook…');
    try {
      const r = readRegister(new Uint8Array(await file.arrayBuffer()));
      if (!r.rows.length) throw new Error('No shipments found under the headings of MASTER SHIPMENT.');
      const known = await registerKnown(), here = new Set(known.registerNos);
      const names = [...new Set(r.rows.map((x) => x.customer))].filter((n) => !known.customers.some((c) => nameScore(c, n) === 1)).sort();
      setReg({ ...r, file: file.name, isNew: r.rows.filter((x) => !here.has(x.registerNo)).length, newCustomers: names });
    } catch (e) { setErr(/invalid zip|unexpected EOF/i.test((e as Error).message) ? 'This is not an Excel .xlsx file.' : (e as Error).message); }
    setBusy('');
  }

  async function save() {
    if (!reg) return;
    const all: ImportResult = { created: 0, updated: 0, same: 0, errors: [], people: [] };
    try {
      for (let i = 0; i < reg.rows.length; i += STEP) {
        setBusy(`Saving ${Math.min(i + STEP, reg.rows.length)} of ${reg.rows.length}…`);
        const r = await importRows(reg.rows.slice(i, i + STEP).map((x) => ({ ...x, card: cardFor(x.customer, reg.rateCards) })));
        if (r.error) throw new Error(r.error);
        all.created += r.created; all.updated += r.updated; all.same += r.same; all.errors.push(...r.errors); all.people.push(...r.people);
      }
      await finishImport({ file: reg.file, created: all.created, updated: all.updated, skipped: all.same, warnings: [...all.errors, ...reg.warnings] });
      setDone(all); setReg(null);
    } catch (e) { setErr(`${(e as Error).message} ${all.created + all.updated} files were saved before it stopped. Choose the workbook again to carry on; nothing is saved twice.`); setReg(null); }
    setBusy('');
  }

  return (
    <section className="card pad stack">
      <label className="fld narrow">Excel workbook (.xlsx)<input type="file" accept=".xlsx,.xlsm" disabled={!!busy} onChange={(e) => open(e.target.files?.[0])} /></label>
      {busy && <p role="status"><b>{busy}</b></p>}
      {err && <div className="callout red" role="alert">{err}</div>}
      {reg && !busy && <>
        <dl className="facts counts">{[[reg.rows.length, 'files in the workbook'], [reg.isNew, 'new files'], [reg.rows.length - reg.isNew, 'already here: only empty boxes are filled'], [reg.newCustomers.length, 'new customers'], [reg.warnings.length, 'things to check']].map(([v, n]) => <div key={n}><dd className="figure">{v}</dd><dt>{n}</dt></div>)}</dl>
        {reg.newCustomers.length > 0 && <details><summary>New customers</summary><p className="small">{reg.newCustomers.join(', ')}</p></details>}
        {reg.warnings.length > 0 && <details open><summary>Things to check in the workbook ({reg.warnings.length})</summary><ul className="small list">{reg.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul></details>}
        <div><button type="button" className="btn acc" onClick={save}>Import {count(reg.rows.length, 'file')}</button></div>
      </>}
      {done && <div className={`callout ${done.errors.length ? 'orange' : 'green'}`} role="status"><div className="stack xs-gap">
        <b>{done.created} new files, {done.updated} filled in, {done.same} unchanged.</b>
        {done.errors.length > 0 && <span>{done.errors.length} rows could not be saved: {done.errors.slice(0, 8).join(' ')}</span>}
        {done.people.length > 0 && <span>Officers added without a login: {done.people.join(', ')}. Give them an email on <Link href="/settings/users">Staff &amp; logins</Link> to let them sign in.</span>}
        <Link href="/shipments?view=all">See the files</Link></div></div>}
    </section>
  );
}
