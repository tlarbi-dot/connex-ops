import Link from 'next/link';
import { count } from '@/lib/format';
import { requireMe } from '@/lib/auth';
import { loadFacts, loadSettings } from '@/lib/data';
import { isWorking } from '@/lib/facts';
import { avgGap, clearanceHours, clearanceStart, fileDate, onTimeClearance } from '@/lib/metrics';
import { days, targets } from '@/lib/sla';
import { isManager } from '@/lib/roles';
import { Icon } from '@/components/Icon';
import { Avatar, Empty, PageHead, Pill, one, type SP } from '@/components/ui';
import { Table } from '@/components/Table';

export const metadata = { title: 'Performance' };
const PERIODS = [['30', 'Last 30 days'], ['90', 'Last 90 days'], ['all', 'All time']] as const;

export default async function PerformancePage(props: { searchParams: Promise<SP> }) {
  const searchParams = await props.searchParams;
  const me = await requireMe();
  const [all, settings] = await Promise.all([loadFacts(), loadSettings()]);
  const cfg = targets(settings);
  const p = PERIODS.find(([k]) => k === one(searchParams.p))?.[0] ?? 'all';
  const since = p === 'all' ? '' : new Date(Date.now() - Number(p) * 86_400_000).toISOString().slice(0, 10);
  const rows = all.filter((s) => fileDate(s) >= since);

  const boe = avgGap(rows, 'boe_submitted_on', 'boe_assessed_on'), arr = avgGap(rows, 'ata', 'cleared_on'), inv = avgGap(rows, 'cleared_on', 'invoiced_at'), total = avgGap(rows, 'pre_alert_on', 'cleared_on');
  const otc = onTimeClearance(rows, cfg);
  const gaps = ([
    ['Pre-alert → permits applied', 'Documentation', 'pre_alert_on', 'permits_applied_on', 1],
    ['Permits applied → approved', 'Agencies', 'permits_applied_on', 'permits_approved_on', cfg.permitDays],
    ['BOE submitted → assessed', 'Customs', 'boe_submitted_on', 'boe_assessed_on', cfg.boeHours / 24],
    ['Assessed → duty paid', 'Customer', 'boe_assessed_on', 'duty_paid_on', 2],
    ['Line requested → line paid', 'Shipping line, Finance', 'line_requested_on', 'line_paid_on', 2],
    ['Trucks requested → received', 'Transporter', 'trucks_requested_on', 'trucks_received_on', 1],
    ['Arrival → cleared', 'Terminal and field', 'ata', 'cleared_on', cfg.arrivalToClearDays],
    ['Cleared → invoiced', 'Finance', 'cleared_on', 'invoiced_at', cfg.invoiceHours / 24],
  ] as const).map(([label, who, a, b, target]) => ({ label, who, target, ...avgGap(rows, a, b) }));
  const maxGap = Math.max(1, ...gaps.map((g) => Math.max(g.avg ?? 0, g.target)));
  const biggest = gaps.filter((g) => g.avg !== null && g.avg > g.target).sort((x, y) => (y.avg! - y.target) - (x.avg! - x.target))[0];

  const buckets = [0, 0, 0, 0, 0, 0];
  let impossible = 0;
  for (const s of rows) {
    const d = Math.floor(days(clearanceStart(s), s.cleared_on));
    if (d < 0) impossible++; else if (d >= 0) buckets[Math.min(5, d)]!++;
  }
  const maxB = Math.max(1, ...buckets);

  const officers = new Map<string, { id: string; files: number; teu: number; ok: number; n: number; ac: number[]; td: number; open: number }>();
  for (const s of rows) {
    if (!s.assigned_officer_id) continue;
    const k = s.assigned_officer_name ?? '—';
    const o = officers.get(k) ?? { id: s.assigned_officer_id, files: 0, teu: 0, ok: 0, n: 0, ac: [], td: 0, open: 0 };
    o.files++; o.teu += s.teu; if (isWorking(s)) o.open++;
    const h = clearanceHours(s); if (h !== null) { o.n++; if (h <= cfg.clearanceHours) o.ok++; }
    const d = days(s.ata, s.cleared_on); if (d >= 0 && d < 120) o.ac.push(d);
    if ((s.truck_delay_days ?? 0) > 0) o.td++;
    officers.set(k, o);
  }
  const waiting = new Map<string, number>();
  for (const s of all) if (s.waiting_on && isWorking(s)) waiting.set(s.waiting_on, (waiting.get(s.waiting_on) ?? 0) + 1);

  const card = (label: string, value: number | null, unit: 'days' | '%', good: boolean, note: string, target: number) => {
    const top = unit === '%' ? 100 : Math.max((value ?? 0) * 1.05, target * 1.5);
    return (
      <div className="card pad stack">
        <div className="row between"><h3>{label}</h3>{value !== null && <Pill cls={good ? 'ok' : 'bad'}>{good ? 'On target' : 'Off target'}</Pill>}</div>
        <span className="figure">{value === null ? '—' : unit === '%' ? `${value.toFixed(1)}%` : `${value.toFixed(1)} days`}</span>
        <span className="bar"><span className={good ? 'ok' : 'bad'} style={{ width: `${Math.min(100, ((value ?? 0) / top) * 100)}%` }} /><span className="tick" title="Target" style={{ left: `${Math.min(99, (target / top) * 100)}%` }} /></span>
        <span className="small muted">{note}</span>
      </div>);
  };

  return (
    <>
      <PageHead art="chart" title="Performance" sub={<>Averages in calendar days, worked out from the dates on each file · {count(rows.length, 'file')}</>}
        actions={<><nav className="seg" aria-label="Period">{PERIODS.map(([k, l]) => <Link key={k} href={`/performance?p=${k}`} className={p === k ? 'on' : ''} aria-current={p === k ? 'true' : undefined}>{l}</Link>)}</nav>{isManager(me.profile.role) && <Link href="/settings" className="btn">Edit targets</Link>}</>} />
      {arr.avg !== null && arr.avg > cfg.arrivalToClearDays && (
        <div className="callout orange"><Icon name="alert" />
          <span><strong>Files take {arr.avg.toFixed(1)} days from arrival to clearance</strong> (target {cfg.arrivalToClearDays}).{otc.pct !== null && otc.pct >= 70 && ` ${otc.pct.toFixed(0)}% clear within ${cfg.clearanceHours} h once the trucks are there, so most of the delay comes before the trucks.`}{biggest && ` Biggest gap against target: ${biggest.label.toLowerCase()} (${biggest.avg!.toFixed(1)} days).`}</span></div>
      )}
      <section className="grid-auto wide">
        {card('BOE submitted → assessed', boe.avg, 'days', (boe.avg ?? 0) * 24 <= cfg.boeHours, `Target ${cfg.boeHours} h · ${count(boe.n, 'file')}`, cfg.boeHours / 24)}
        {card(`Cleared within ${cfg.clearanceHours} h`, otc.pct, '%', (otc.pct ?? 0) >= cfg.onTimePct, `${otc.ok} of ${otc.n} · goal ${cfg.onTimePct}% · from trucks received`, cfg.onTimePct)}
        {card('Arrival → cleared', arr.avg, 'days', (arr.avg ?? 0) <= cfg.arrivalToClearDays, `Target ${cfg.arrivalToClearDays} days · ${count(arr.n, 'file')}`, cfg.arrivalToClearDays)}
        {card('Cleared → invoiced', inv.avg, 'days', (inv.avg ?? 0) * 24 <= cfg.invoiceHours, `Target ${cfg.invoiceHours} h · ${count(inv.n, 'file')}`, cfg.invoiceHours / 24)}
      </section>
      <section className="grid-2">
        <div className="card pad stack">
          <div><h2>Where the days go</h2><p className="small muted">Average days per step. Black tick = target.{total.avg !== null && ` Pre-alert to clearance: ${total.avg.toFixed(1)} days.`}</p></div>
          {gaps.map((g) => (
            <div key={g.label} className="hbar">
              <span>{g.label}<br /><span className="xs muted">{g.who} · {count(g.n, 'file')}</span></span>
              <span className="bar"><span className={(g.avg ?? 0) <= g.target ? 'ok' : g.avg! > g.target * 1.5 ? 'bad' : 'warn'} style={{ width: `${((g.avg ?? 0) / maxGap) * 100}%` }} /><span className="tick" style={{ left: `${(g.target / maxGap) * 100}%` }} /></span>
              <span>{g.avg === null ? '—' : `${g.avg.toFixed(1)} d`}</span>
            </div>))}
        </div>
        <div className="stack lg">
          <div className="card pad stack">
            <div><h2>Clearance time after trucks arrive</h2><p className="small muted">Files by days from trucks received to cleared.</p></div>
            <div className="cols">{buckets.map((b, i) => <div key={i}><span>{b}</span><i className={i * 24 <= cfg.clearanceHours ? 'ok' : 'bad'} style={{ height: `${(b / maxB) * 88}%` }} /></div>)}</div>
            <div className="col-labels">{['0 d', '1 d', '2 d', '3 d', '4 d', '5+ d'].map((l) => <span key={l}>{l}</span>)}</div>
            {impossible > 0 && <p className="small"><Pill cls="bad">{count(impossible, 'file')}</Pill> with a clearance date before the trucks arrived. Check the dates.</p>}
          </div>
          <div className="card pad stack">
            <h2>Open files waiting on someone</h2>
            {waiting.size ? [...waiting].sort((a, b) => b[1] - a[1]).map(([k, n]) => <Link key={k} href="/shipments?view=blocked" className="hbar"><span>{k}</span><span className="bar"><span className="two" style={{ width: `${(n / Math.max(...waiting.values())) * 100}%` }} /></span><span>{n}</span></Link>)
              : <p className="small muted">No open file is marked as waiting. When the team marks one on its Steps tab, the cause of the delay is counted here.</p>}
          </div>
        </div>
      </section>
      <section className="card">
        <div className="sec-head"><h2>Officers</h2><span className="small muted">Files in the chosen period</span></div>
        {officers.size ? <Table excel="Officers">
          <thead><tr><th>Officer</th><th className="r">Files</th><th className="r">TEU</th><th>Cleared within {cfg.clearanceHours} h</th><th className="r">Arrival → cleared</th><th className="r">Truck delays</th><th className="r">Open now</th></tr></thead>
          <tbody>{[...officers].sort((a, b) => b[1].files - a[1].files).map(([name, o]) => { const pct = o.n ? (o.ok / o.n) * 100 : null; return (
            <tr key={name}><td><span className="row nowrap strong"><Avatar name={name} />{name}</span></td><td className="r">{o.files}</td><td className="r">{Math.round(o.teu)}</td>
              <td><span className="row nowrap"><span className="bar cell"><span className={(pct ?? 0) >= cfg.onTimePct ? 'ok' : 'warn'} style={{ width: `${pct ?? 0}%` }} /></span><span>{pct === null ? '—' : `${pct.toFixed(0)}%`}</span></span></td>
              <td className="r">{o.ac.length ? `${(o.ac.reduce((x, y) => x + y, 0) / o.ac.length).toFixed(1)} d` : '—'}</td><td className="r">{o.td}</td><td className="r"><Link href={`/shipments?officer=${o.id}`}>{o.open}</Link></td></tr>); })}</tbody>
        </Table> : <Empty>No files with an officer in this period.</Empty>}
      </section>
    </>
  );
}
