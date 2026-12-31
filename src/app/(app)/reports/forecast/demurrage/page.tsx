import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireMe } from '@/lib/auth';
import { loadSettings } from '@/lib/data';
import { loadForecast } from '@/lib/forecastData';
import { addDays } from '@/lib/forecast';
import { hasLevels } from '@/lib/demurrage';
import { canSeeForecast } from '@/lib/roles';
import { count, fmtDate, money } from '@/lib/format';
import { x } from '@/lib/cells';
import { Choose } from '@/components/Choose';
import { Icon } from '@/components/Icon';
import { PrintButton } from '@/components/PrintButton';
import { Empty, Fig, PageHead, Pill, one, type SP } from '@/components/ui';
import { Table } from '@/components/Table';

export const metadata = { title: 'Demurrage forecast' };
const PAGE = '/reports/forecast', LEVEL = ['ok', 'warn', 'warn', 'bad'] as const, whole = (v: number) => (v ? Math.round(v).toLocaleString('en-GB') : '—');

/** What containers in the port cost after their free time: so far, and by the day they are expected to leave. */
export default async function DemurragePage(props: { searchParams: Promise<SP> }) {
  const sp = await props.searchParams, me = await requireMe(), settings = await loadSettings();
  if (!canSeeForecast(me.profile, settings)) redirect(PAGE);
  const { a, today, names, customer, late: { rows, gaps } } = await loadForecast(settings, one(sp.customer)), l = a.demurrage;
  const sum = (of: (r: (typeof rows)[number]) => number, list = rows) => list.reduce((t, r) => t + of(r), 0);
  const running = rows.filter((r) => r.over > 0), soon = rows.filter((r) => r.freeUntil >= today && r.freeUntil <= addDays(today, 7)), unsure = running.filter((r) => !r.sure);
  const q = customer ? `&customer=${customer.value}` : '', missing = [...new Set(gaps.map((g) => g.why))].map((why) => ({ why, list: gaps.filter((g) => g.why === why).map((g) => g.file) }));
  return (
    <>
      <PageHead art="chart" title="Demurrage forecast" crumb={<Link href={`${PAGE}?by=week${q}`}>Cash flow forecast</Link>} sub={customer ? customer.label : 'Containers that stay in the port after their free time, in GHS'}
        actions={<><nav className="seg" aria-label="Show"><Link href={`${PAGE}?by=week${q}`}>Weekly</Link><Link href={`${PAGE}?by=month${q}`}>Monthly</Link><Link href={`${PAGE}/demurrage${q.replace('&', '?')}`} className="on" aria-current="true">Demurrage</Link></nav>
          <Choose label="Customer" name="customer" value={customer?.value ?? ''} base={`${PAGE}/demurrage`} all="All customers" options={names} />
          <Link href={`${PAGE}/assumptions#demurrage`} className="btn"><Icon name="settings" size={18} />Levels</Link><PrintButton /></>}>
        <div className="figs amounts">
          <Fig v={money(sum((r) => r.soFar))} bad={running.length > 0} n={<><b>Up to today</b><br />{fmtDate(today)}</>} />
          <Fig v={money(sum((r) => r.forecast))} n={<><b>Forecast</b><br />By the day they are expected to leave</>} />
          <Fig v={money(sum((r) => r.nextDay))} n={<><b>Each extra day</b><br />At today’s levels</>} />
          <Fig v={sum((r) => r.count, running)} n={<><b>Containers over free time</b><br />{count(running.length, 'file')}</>} />
          <Fig v={sum((r) => r.count, soon)} n={<><b>Free time ends soon</b><br />Containers, within 7 days</>} />
        </div>
      </PageHead>
      {!hasLevels(l) && <div className="callout orange"><Icon name="alert" /><span><strong>There are no demurrage levels yet.</strong> <Link href={`${PAGE}/assumptions#demurrage`}>Fill them in</Link>.</span></div>}
      {unsure.length > 0 && <div className="callout orange"><Icon name="alert" /><span><strong>{money(sum((r) => r.soFar, unsure))} of “Up to today” is not certain.</strong> {count(unsure.length, 'file has', 'files have')} no arrival date, so the ETA is used. If the containers have left already, mark the file as released or cleared.</span></div>}
      {hasLevels(l) && <section className="card pad"><h2>How it is worked out</h2><p className="small">After the free days, per container per day: <b>{l.currency} {l.rate1}</b> for {count(l.days1, 'day')}, then <b>{l.currency} {l.rate2}</b> for {count(l.days2, 'day')}, then <b>{l.currency} {l.rate3}</b>. Expected to leave {count(l.clear, 'day')} after arrival, or {count(l.clear, 'day')} from today if that has passed.</p></section>}
      <section className="card tight"><div className="sec-head"><h2>Per file</h2><span className="small muted">{count(rows.length, 'file')}, GHS</span></div>
        {rows.length ? <Table excel="Demurrage forecast"><thead><tr><th>File</th><th>Arrived</th><th>Free until</th><th className="r">Containers</th><th className="r">Days over</th><th>Level</th><th className="r">Up to today</th><th className="r">Extra day</th><th>Leaves</th><th className="r">Forecast</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.file.id} className="hover"><td {...x(r.file.file_ref, { Customer: r.file.customer_name, Status: r.file.status })}><Link href={`/shipments/${r.file.id}`} className="go mono">{r.file.file_ref}</Link><div className="small">{r.file.customer_name}</div><div className="xs muted">{r.file.status}</div></td>
            <td {...x(r.arrived, { 'Arrival from': r.sure ? 'Arrival date' : 'ETA' })}>{fmtDate(r.arrived)}{!r.sure && <div className="xs muted">ETA</div>}</td><td {...x(r.freeUntil)}>{fmtDate(r.freeUntil)}</td><td className="r" {...x(r.count)}>{r.count}</td><td className="r" {...x(r.over)}>{r.over || '—'}</td>
            <td {...x(r.level ? `Level ${r.level}` : 'Free')}><Pill cls={LEVEL[r.level]}>{r.level ? `Level ${r.level}` : 'Free'}</Pill></td><td className="r" {...x(r.soFar)}>{whole(r.soFar)}</td><td className="r" {...x(r.nextDay)}>{whole(r.nextDay)}</td><td {...x(r.leaves)}>{fmtDate(r.leaves)}</td><td className="r strong" {...x(r.forecast)}>{whole(r.forecast)}</td></tr>)}</tbody></Table>
          : <Empty icon="ship">No container is over its free time, or close to it.</Empty>}</section>
      {missing.length > 0 && <section className="card pad stack"><h2>Files that could not be counted</h2>{missing.map((g) => <div key={g.why}><b>{g.why}: {count(g.list.length, 'file')}</b><details><summary className="small">Show the files</summary><p className="small">{g.list.map((s, i) => <span key={s.id}>{i > 0 && ', '}<Link className="mono" href={`/shipments/${s.id}?tab=details`}>{s.file_ref}</Link></span>)}</p></details></div>)}</section>}
    </>
  );
}
