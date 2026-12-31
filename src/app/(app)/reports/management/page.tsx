import Link from 'next/link';
import { requireMe } from '@/lib/auth';
import { db } from '@/lib/supabase/server';
import { latest, loadFacts, loadSettings, staffMap } from '@/lib/data';
import { canSeeMonthly, canWrite } from '@/lib/roles';
import { fmtDate } from '@/lib/format';
import { monthName, monthsOf } from '@/lib/monthly';
import { spanOf, weeksOf, type Report } from '@/lib/management';
import { aiReady } from '@/lib/ai';
import { Icon } from '@/components/Icon';
import { Empty, PageHead } from '@/components/ui';
import { SubmitButton } from '@/components/SubmitButton';
import { Table } from '@/components/Table';
import { createReport } from './actions';

export const metadata = { title: 'Management report' };
/** Claude needs up to a few minutes to write. */
export const maxDuration = 300;

export default async function ManagementReports() {
  const me = await requireMe(), settings = await loadSettings();
  if (!canSeeMonthly(me.profile, settings)) return <><PageHead art="report" title="Management report" /><section className="card"><Empty icon="lock">This page is only for the Managing Director and the people they choose on the Monthly report. Ask them if you need it.</Empty></section></>;
  const [facts, names, rows] = await Promise.all([loadFacts(), staffMap(),
    latest(100, false, (a, b) => db().from('management_reports').select('id, period, currency, report, created_at, created_by').eq('archived', false).order('created_at', { ascending: false }).order('id').range(a, b))]);
  const today = new Date().toISOString().slice(0, 10), months = monthsOf(facts, today).slice(0, 12), ready = aiReady(), write = canWrite(me.profile.role);
  // In the first days of a month the report is about the month before.
  const first = Number(today.slice(8)) <= 10 && months[1] ? months[1] : months[0];
  return (
    <>
      <PageHead art="report" title="Management report" sub="Claude, an AI, writes the summary and the action points. The app works out the figures." />
      <section className="stack lg">
        {write && <div className="card pad stack"><h2>New report</h2>
          {ready ? <>
            <form action={createReport} className="filters own">
              <label className="row">Period<select name="period" className="input auto" defaultValue={first}>
                <optgroup label="Month">{months.map((k) => <option key={k} value={k}>{monthName(k)}{k === today.slice(0, 7) ? ', up to today' : ''}</option>)}</optgroup>
                <optgroup label="Week">{weeksOf(today).map((k) => <option key={k} value={k}>Week to {fmtDate(k)}</option>)}</optgroup></select></label>
              <label className="row">Money in<select name="currency" className="input auto" defaultValue="GHS"><option>GHS</option><option>USD</option></select></label>
              <SubmitButton className="btn acc" busy="Writing… about a minute">Write the report</SubmitButton>
            </form>
            <p className="small muted">Claude gets the figures of the period. Customers, staff and files go as “Customer A”, “Officer 1” and “File 1”; the app puts the names back. Anthropic, the maker of Claude, keeps what is sent for 30 days. Each report costs a little, and at most 10 can be written in 24 hours.</p>
          </> : <div className="callout"><Icon name="info" /><span><strong>The AI is not switched on yet.</strong> This app needs its own Claude key, saved in Vercel. Your subscription to the Claude app does not cover it.</span></div>}
        </div>}
        <div className="card"><div className="sec-head"><h2>Reports</h2></div>{rows.length === 0 ? <Empty>No reports yet.</Empty> :
          <Table excel={false}><thead><tr><th>Period</th><th>Main message</th><th>Written</th><th>By</th></tr></thead><tbody>{rows.map((r) => <tr key={r.id}>
            <td><Link href={`/reports/management/${r.id}`}>{spanOf(r.period, '9999-12-31')?.name ?? r.period}</Link> <span className="xs muted">{r.currency}</span></td><td className="wrap">{(r.report as unknown as Report).headline}</td><td>{fmtDate(r.created_at)}</td><td>{names.get(r.created_by ?? '') ?? '—'}</td></tr>)}</tbody></Table>}</div>
      </section>
    </>
  );
}
