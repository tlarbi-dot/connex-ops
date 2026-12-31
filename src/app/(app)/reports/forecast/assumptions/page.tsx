import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireMe } from '@/lib/auth';
import { loadCustomers, loadSettings } from '@/lib/data';
import { ratesOf } from '@/lib/metrics';
import { assumptions, clientOf } from '@/lib/forecast';
import { canSeeForecast, isManager } from '@/lib/roles';
import { CURRENCIES } from '@/lib/constants';
import { updateForecastClients, updateForecastRates } from '@/app/actions';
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
            <tbody>{a.charges.map((c, i) => <tr key={c.name}><td><b>{c.name}</b></td><td>{n(`r20_${i}`, `${c.name} per 20ft`, c.r20)}</td><td>{n(`r40_${i}`, `${c.name} per 40ft`, c.r40)}</td><td>{n(`flat_${i}`, `${c.name} flat`, c.flat)}</td><td>{n(`pct_${i}`, `${c.name} % of CIF`, c.pct, { max: 100 })}</td>
              <td><select className="input" name={`cur_${i}`} aria-label={`${c.name} currency`} defaultValue={c.currency}>{CURRENCIES.map((k) => <option key={k}>{k}</option>)}</select></td>
              <td>{n(`days_${i}`, `${c.name} days to ETA`, 0, { min: -365, max: 365, step: 1, defaultValue: c.days, required: true })}</td><td><input className="input payee" name={`payee_${i}`} aria-label={`${c.name} payee`} defaultValue={c.payee} maxLength={80} /></td>
              <td className="tick"><input type="checkbox" name={`imp_${i}`} aria-label={`${c.name} for imports`} defaultChecked={c.imports} /></td><td className="tick"><input type="checkbox" name={`exp_${i}`} aria-label={`${c.name} for exports`} defaultChecked={c.exports} /></td></tr>)}</tbody></table></div>
          <div className="pad stack"><label className="fld box-lg">Late weeks shown in the chart<input name="history" type="number" min="0" max="12" step="1" defaultValue={a.history} required /></label>
            <p className="small muted">Rates in another currency use the exchange rates of the app: {Object.entries(rates).filter(([k]) => k !== 'GHS').map(([k, v]) => `1 ${k} = ${v}`).join(', ')}.{edit && <> Change them under <Link href="/settings">Limits &amp; thresholds</Link>.</>}</p>
            {edit && <div><SubmitButton className="btn pri">Save rates</SubmitButton></div>}</div></fieldset></form></section>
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
