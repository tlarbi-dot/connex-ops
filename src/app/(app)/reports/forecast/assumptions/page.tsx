import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireMe } from '@/lib/auth';
import { loadCustomers, loadSettings } from '@/lib/data';
import { ratesOf } from '@/lib/metrics';
import { assumptions, clientOf } from '@/lib/forecast';
import { canSeeForecast, isManager } from '@/lib/roles';
import { CURRENCIES } from '@/lib/constants';
import { updateForecastClients, updateForecastDemurrage, updateForecastRates } from '@/app/actions';
import { PageHead, Pill } from '@/components/ui';
import { SubmitButton } from '@/components/SubmitButton';

export const metadata = { title: 'Forecast assumptions' };

/** The yellow cells of the assumptions sheet: rates, timing, payees, and which charges we pay for which customer. */
export default async function AssumptionsPage() {
  const me = await requireMe(), settings = await loadSettings();
  if (!canSeeForecast(me.profile, settings)) redirect('/reports/forecast');
  const a = assumptions(settings), customers = await loadCustomers(), rates = ratesOf(settings), edit = isManager(me.profile.role);
  const known = customers.map((c) => ({ id: c.id, name: c.name, row: clientOf(a, c.id, c.name) })), taken = new Set(known.map((k) => k.row));
  const rows = [...known, ...a.clients.filter((c) => !taken.has(c)).map((row) => ({ id: row.id, name: row.name, row }))];
  const n = (name: string, label: string, v: number, more = {}) => <input className="input" name={name} aria-label={label} type="number" step="any" min="0" defaultValue={v || ''} placeholder="0" {...more} />;
  return (
    <>
      <PageHead art="settings" title="Forecast assumptions" crumb={<Link href="/reports/forecast">Cash flow forecast</Link>} sub="Estimate = rate 20ft × number of 20ft + rate 40ft × number of 40ft + flat rate + % of the CIF value" />
      <section className="card"><div className="sec-head"><h2>Rates and timing</h2><span className="small muted">Days to ETA: −7 is one week before the ship arrives</span></div>
        <form action={updateForecastRates}><fieldset disabled={!edit}>
          <div className="table-wrap keep" tabIndex={0} role="region" aria-label="Rates of the charges"><table className="fc-rates"><thead><tr><th>Charge</th><th>Per 20ft</th><th>Per 40ft</th><th>Flat, per file</th><th>% of CIF</th><th>Currency</th><th>Days to ETA</th><th>Payee</th><th>Imports</th><th>Exports</th></tr></thead>
            <tbody>{a.charges.map((c, i) => <tr key={c.name}><td><b>{c.name}</b></td>{c.name === 'Demurrages' ? <td colSpan={6} className="small muted">Per day, with the <a href="#demurrage">demurrage levels</a> below</td> : <><td>{n(`r20_${i}`, `${c.name} per 20ft`, c.r20)}</td><td>{n(`r40_${i}`, `${c.name} per 40ft`, c.r40)}</td><td>{n(`flat_${i}`, `${c.name} flat`, c.flat)}</td><td>{n(`pct_${i}`, `${c.name} % of CIF`, c.pct, { max: 100 })}</td>
              <td><select className="input" name={`cur_${i}`} aria-label={`${c.name} currency`} defaultValue={c.currency}>{CURRENCIES.map((k) => <option key={k}>{k}</option>)}</select></td>
              <td>{n(`days_${i}`, `${c.name} days to ETA`, 0, { min: -365, max: 365, step: 1, defaultValue: c.days, required: true })}</td></>}<td><input className="input payee" name={`payee_${i}`} aria-label={`${c.name} payee`} defaultValue={c.payee} maxLength={80} /></td>
              <td className="tick"><input type="checkbox" name={`imp_${i}`} aria-label={`${c.name} for imports`} defaultChecked={c.imports} /></td><td className="tick">{c.name === 'Demurrages' ? <span className="muted">—</span> : <input type="checkbox" name={`exp_${i}`} aria-label={`${c.name} for exports`} defaultChecked={c.exports} />}</td></tr>)}</tbody></table></div>
          <div className="pad stack"><label className="fld box-lg">Late weeks shown in the chart<input name="history" type="number" min="0" max="12" step="1" defaultValue={a.history} required /></label>
            <p className="small muted">Rates in another currency use the exchange rates of the app: {Object.entries(rates).filter(([k]) => k !== 'GHS').map(([k, v]) => `1 ${k} = ${v}`).join(', ')}.{edit && <> Change them under <Link href="/settings">Limits &amp; thresholds</Link>.</>}</p>
            {edit && <div><SubmitButton className="btn pri">Save rates</SubmitButton></div>}</div></fieldset></form></section>
      <section className="card pad stack" id="demurrage"><div className="row between"><h2>Demurrage levels</h2><span className="small muted">Per container per day, after the free days</span></div>
        <form action={updateForecastDemurrage}><fieldset disabled={!edit} className="stack"><div className="form-grid">
          <label className="fld">Level 1, per day{n('rate1', 'Level 1 per day', a.demurrage.rate1)}</label><label className="fld">Level 1, number of days{n('days1', 'Level 1 days', a.demurrage.days1, { step: 1, max: 365 })}</label>
          <label className="fld">Level 2, per day{n('rate2', 'Level 2 per day', a.demurrage.rate2)}</label><label className="fld">Level 2, number of days{n('days2', 'Level 2 days', a.demurrage.days2, { step: 1, max: 365 })}</label>
          <label className="fld">Level 3, per day after that{n('rate3', 'Level 3 per day', a.demurrage.rate3)}</label><label className="fld">Currency<select className="input" name="currency" defaultValue={a.demurrage.currency}>{CURRENCIES.map((k) => <option key={k}>{k}</option>)}</select></label>
          <label className="fld">Days from arrival until a container leaves{n('clear', 'Days until a container leaves', a.demurrage.clear, { step: 1, max: 365 })}</label></div>
          <p className="small muted">When that day has passed, the same number of days counts from today. Free days come from the container or the file, else from Limits &amp; thresholds.</p>
          {edit && <div><SubmitButton className="btn pri">Save levels</SubmitButton></div>}</fieldset></form></section>
      <section className="card" id="customers"><div className="sec-head"><h2>Which charges we pay for each customer</h2><span className="small muted">Ticked = we pay it</span></div>
        <form action={updateForecastClients}><fieldset disabled={!edit}>
          <div className="table-wrap keep tall" tabIndex={0} role="region" aria-label="Charges per customer"><table className="fc-clients"><thead><tr><th>Customer</th>{a.charges.map((c) => <th key={c.name}>{c.name}</th>)}</tr></thead><tbody>
            <tr><td><b>Usual charges</b><div className="xs muted">For new customers</div></td>{a.charges.map((c) => <td key={c.name} className="tick"><input type="checkbox" name="on_standard" value={c.name} aria-label={`Usual: ${c.name}`} defaultChecked={a.standard.includes(c.name)} /></td>)}</tr>
            {rows.map((r, i) => <tr key={r.id ?? r.name}><td><input type="hidden" name="row" value={JSON.stringify({ k: String(i), id: r.id, name: r.name })} />{r.name}{!r.row && <div><Pill cls="warn">Usual charges, please check</Pill></div>}{!r.id && <div className="xs muted">No file in the app yet</div>}</td>
              {a.charges.map((c) => <td key={c.name} className="tick"><input type="checkbox" name={`on_${i}`} value={c.name} aria-label={`${r.name}: ${c.name}`} defaultChecked={(r.row?.on ?? a.standard).includes(c.name)} /></td>)}</tr>)}</tbody></table></div>
          {edit && <div className="pad"><SubmitButton className="btn pri">Save customers</SubmitButton></div>}</fieldset></form></section>
    </>
  );
}
