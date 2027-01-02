import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireMe } from '@/lib/auth';
import { db } from '@/lib/supabase/server';
import { approves, canSetLimits, isManager } from '@/lib/roles';
import { CURRENCIES, ENUMS } from '@/lib/constants';
import { formDefaults, loadStaff, loadSteps } from '@/lib/data';
import { updateDefaults, updateExpected, updateLimits, updateSetting, updateStepHours } from '@/app/actions';
import { PageHead } from '@/components/ui';
import { Icon } from '@/components/Icon';
import { Field, Select } from '@/components/form';
import { SubmitButton } from '@/components/SubmitButton';

export const metadata = { title: 'Limits & thresholds' };

const TITLES: Record<string, string> = {
  'authority.payment_request': 'Approve payments (GHS)', 'authority.cash_advance': 'Approve cash advances (GHS)',
  'authority.cost_write_off': 'Write off costs (GHS)', 'authority.quote_discount': 'Discount on a quote (%)', 'authority.credit_extension': 'Extra credit (days)',
};
/** Plain names. `below` = the colour starts under the number instead of from it. */
const RULES: Record<string, { t: string; below?: boolean }> = {
  fx_to_ghs: { t: 'Exchange rates, in GHS' },
  cash_advance_retire_hours: { t: 'Hours allowed to retire a cash advance' },
  cost_variance_pct: { t: 'Flag a cost that differs from its estimate by more than (%)' },
  'thresholds.free_time': { t: 'Container free time: days left' },
  'thresholds.payment_deadline': { t: 'Payment deadline: hours left' },
  'thresholds.next_action': { t: 'Next action: hours overdue' },
  'thresholds.margin': { t: 'Customer margin on Finance (%)', below: true },
  sla_targets: { t: 'Service targets' },
  'thresholds.invoice_overdue': { t: 'Customer invoice: days overdue' },
  billing: { t: 'VAT and disbursement fee (%)' },
  invoicing_days_after_delivery: { t: 'Days allowed from delivery to invoice (files without customs clearance)' },
};
const TARGETS: Record<string, string> = { boe_hours: 'BOE assessed (hours)', clearance_hours: 'Clear after trucks (hours)', arrival_to_clear_days: 'Arrival to cleared (days)', permit_days: 'Permits (days)', invoice_hours: 'Invoice after clearing (hours)', idle_days: 'Idle file (days)', arrival_window_days: 'Arriving soon (days)', default_free_days: 'Standard free days', on_time_pct: 'On-time goal (%)', vat_pct: 'VAT on our fees', disbursement_min_pct: 'Lowest disbursement fee', disbursement_max_pct: 'Highest disbursement fee' };
const boxLabel = (k: string, below?: boolean) => (TARGETS[k] ? TARGETS[k] : /^[A-Z]{3}$/.test(k) ? `1 ${k} =` : `${k.startsWith('amber') ? 'Amber' : 'Red'} ${below ? 'below' : 'at'}`);
const HOW: Record<string, string> = {
  'authority.payment_request': 'The largest payment this role may approve.',
  'authority.cash_advance': 'The largest cash advance this role may approve.',
  'authority.cost_write_off': 'All costs of one file together that are not billed to the customer.',
  'authority.quote_discount': 'How far a quote may be below the price list, or the invoices of a file below its quote.',
  'authority.credit_extension': 'Days added to a customer’s credit terms, or an invoice due later than those terms.',
};

export default async function SettingsPage() {
  const me = await requireMe();
  if (!isManager(me.profile.role)) redirect('/dashboard');
  const md = canSetLimits(me.profile.role);
  const { data } = await db().from('settings').select('*').eq('archived', false).order('key');
  const limits = (data ?? []).filter((s) => s.key.startsWith('authority.'));
  const rest = (data ?? []).filter((s) => !s.key.startsWith('authority.') && !s.key.startsWith('access.') && !s.key.startsWith('forecast.') && !['expected_documents', 'form_defaults'].includes(s.key));
  const expected = ((data ?? []).find((s) => s.key === 'expected_documents')?.value ?? {}) as Record<string, string[]>;
  const start = formDefaults(Object.fromEntries((data ?? []).map((s) => [s.key, s.value])));
  const [steps, staff] = await Promise.all([loadSteps(), loadStaff()]);
  const chiefs = staff.filter((p) => p.active && p.role === 'Managing Director').map((p) => p.full_name).join(', ');
  return (
    <>
      <PageHead art="settings" title="Limits and thresholds" sub={<>Changes apply at once and are kept in the audit log.</>} />
      <section className="card">
        <div className="sec-head"><h2>Who can approve what</h2><span className="small muted">0 = cannot approve</span></div>
        <div className="pad stack">{!md && <p className="callout"><Icon name="lock" /><span><b>You can read these limits but not change them.</b> Only the Managing Director can{chiefs ? `: ${chiefs}` : ''}.</span></p>}
        <p className="small muted">Above a limit, a discount, write-off or longer credit is not refused: it waits under <Link href="/payments#limits">Payments</Link> until somebody with a higher limit approves it. Nobody approves their own.</p></div>
        <div className="pad stack">{limits.map((s) => {
          const l = ((s.value as { limits?: Record<string, number | null> })?.limits) ?? {};
          return (
            <form key={s.key} action={updateLimits} className="stack rule">
              <input type="hidden" name="key" value={s.key} />
              <div className="row between"><h3>{TITLES[s.key] ?? s.key}</h3><span className="pill ok">Enforced by the database</span></div>
              {HOW[s.key] && <p className="small muted">{HOW[s.key]}</p>}
              <fieldset disabled={!md} className="form-grid small-boxes">{ENUMS.role.filter(approves).map((r) => <div key={r} className="stack xs-gap"><label className="fld">{r}<input name={`role_${r}`} type="number" min="0" step="any" defaultValue={r in l ? l[r] ?? '' : 0} /></label><label className="row small nowrap"><input type="checkbox" name={`nolimit_${r}`} defaultChecked={r in l && l[r] === null} />No limit</label></div>)}</fieldset>
              {md && <div><SubmitButton className="btn sm pri">Save limits</SubmitButton></div>}
            </form>);
        })}</div>
      </section>
      <section className="card"><div className="sec-head"><h2>Thresholds and rates</h2></div>
        <div className="pad stack">{rest.map((s) => {
          const rule = RULES[s.key];
          const boxes = s.value && typeof s.value === 'object' ? Object.entries(s.value as Record<string, number>).filter(([k]) => k !== 'GHS').sort(([a], [b]) => a.localeCompare(b)) : null;
          return (
            <form key={s.key} action={updateSetting} className="stack rule">
              <input type="hidden" name="key" value={s.key} />
              <h3>{rule?.t ?? s.key}</h3>
              <div className="row end">
                {boxes ? boxes.map(([k, v]) => <label key={k} className={`fld ${TARGETS[k] ? 'box-lg' : 'box'}`}>{boxLabel(k, rule?.below)}<input name={`v_${k}`} type="number" min="0" step="any" defaultValue={v} required /></label>)
                  : <input name="value" type="number" min="0" step="any" defaultValue={Number(s.value)} aria-label={rule?.t ?? s.key} className="input box" required />}
                <SubmitButton className="btn">Save</SubmitButton>
              </div>
            </form>);
        })}</div>
      </section>
      <section className="card"><div className="sec-head"><h2>What a new file starts with</h2><span className="small muted">Can be changed on every file</span></div>
        <form action={updateDefaults} className="pad stack"><div className="form-grid"><Field label="Port of discharge" name="port_of_discharge" defaultValue={start.port} /><Select label="Currency" name="currency" options={CURRENCIES} defaultValue={start.currency} />
          <Field label="Customs regimes to choose from" name="regimes" type="textarea" defaultValue={start.regimes.join('\n')} hint="One per line" wide /></div><div><SubmitButton className="btn pri">Save starting values</SubmitButton></div></form>
      </section>
      <section className="card"><div className="sec-head"><h2>Hours allowed for each step</h2><span className="small muted">Sets the deadline of the automatic next action</span></div>
        <form action={updateStepHours} className="pad stack"><div className="form-grid">{steps.map((w) => <label key={w.key} className="fld">{w.position}. {w.label}<input name={`h_${w.key}`} type="number" min="1" step="1" defaultValue={w.due_hours} required /></label>)}</div><div><SubmitButton className="btn pri">Save hours</SubmitButton></div></form>
      </section>
      <section className="card"><div className="sec-head"><h2>Papers a new file should have</h2><span className="small muted">Listed as missing until they arrive</span></div>
        <form action={updateExpected} className="pad stack">{ENUMS.service.map((sv) => <fieldset key={sv}><legend>{sv}</legend><div className="row ticks">{ENUMS.docType.filter((d) => d !== 'Other').map((d) => <label key={d} className="row"><input type="checkbox" name={`docs_${sv}`} value={d} defaultChecked={expected[sv]?.includes(d)} />{d}</label>)}</div></fieldset>)}<div><SubmitButton className="btn pri">Save papers</SubmitButton></div></form>
      </section>
    </>
  );
}
