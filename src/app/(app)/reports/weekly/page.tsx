import Link from 'next/link';
import { requireMe } from '@/lib/auth';
import { loadFacts, loadSettings } from '@/lib/data';
import { isWorking, type Facts } from '@/lib/facts';
import { toInvoice } from '@/lib/filters';
import { converter, fileDate, onTimeClearance, sum, within } from '@/lib/metrics';
import { alerts, targets } from '@/lib/sla';
import { canSeeFinance } from '@/lib/roles';
import { fmtDate, money, toIsoDate } from '@/lib/format';
import { PrintButton } from '@/components/PrintButton';
import { Icon } from '@/components/Icon';
import { Empty, Fig, PageHead, Pill, one, type SP } from '@/components/ui';
import { DateBox } from '@/components/DateBox';
import { Table } from '@/components/Table';
import { x } from '@/lib/cells';

export const metadata = { title: 'Weekly report' };
const DAY = 86_400_000;

export default async function WeeklyReport(props: { searchParams: Promise<SP> }) {
  const searchParams = await props.searchParams;
  const me = await requireMe();
  const [rows, settings] = await Promise.all([loadFacts(), loadSettings()]);
  const cfg = targets(settings), ghs = converter(settings, 'GHS'), fin = canSeeFinance(me.profile.role);
  const today = Date.parse(new Date().toISOString().slice(0, 10));
  const asked = toIsoDate(one(searchParams.week));
  // Weeks run Monday to Sunday; without a choice, the last full week.
  const end = asked ? Date.parse(asked) : today - (new Date(today).getUTCDay() || 7) * DAY;
  const start = end - 6 * DAY;
  const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
  const stats = (a: number, b: number) => {
    const cleared = rows.filter((s) => within(s.cleared_on, a, b)), opened = rows.filter((s) => within(fileDate(s), a, b)), invoiced = rows.filter((s) => within(s.invoiced_at, a, b));
    return { opened, cleared, invoiced, arrived: rows.filter((s) => within(s.ata, a, b)).length, onTime: onTimeClearance(cleared, cfg).pct, delays: cleared.filter((s) => (s.truck_delay_days ?? 0) > 0).length };
  };
  const w = stats(start, end + DAY - 1), p = stats(start - 7 * DAY, start - 1);
  const open = rows.filter(isWorking), bill = rows.filter(toInvoice), toClose = rows.filter((s) => s.status === 'Invoiced');
  const late = alerts(rows, cfg).filter((x) => x.top.severity === 'bad');
  const teu = (l: Facts[]) => Math.round(sum(l, (s) => s.teu)), value = (l: Facts[]) => money(sum(l, (s) => ghs(s.revenue, s.currency, s.fx_rate)));
  const delta = (a: number, b: number) => (a === b ? 'same as the week before' : `${a > b ? '▲' : '▼'} ${Math.abs(a - b)} on the week before`);
  const kpis: [string, string, string][] = [
    ['Files opened', String(w.opened.length), `${teu(w.opened)} TEU · ${delta(w.opened.length, p.opened.length)}`], ['Files cleared', String(w.cleared.length), `${teu(w.cleared)} TEU · ${delta(w.cleared.length, p.cleared.length)}`],
    ['Cleared on time', w.onTime === null ? '—' : `${w.onTime.toFixed(0)}%`, `goal ${cfg.onTimePct}% · week before ${p.onTime === null ? '—' : `${p.onTime.toFixed(0)}%`}`], ['Arrivals', String(w.arrived), delta(w.arrived, p.arrived)],
    ['Files invoiced', String(w.invoiced.length), fin ? value(w.invoiced) : delta(w.invoiced.length, p.invoiced.length)], ['Trucks delayed', String(w.delays), 'on files cleared this week'],
    ['Open files now', String(open.length), `${teu(open)} TEU in progress`], ['Waiting to be invoiced now', String(bill.length), fin ? value(bill) : 'cleared, not invoiced'],
    ['Waiting to be closed now', String(toClose.length), 'invoiced, not closed'], ['Late files now', String(late.length), 'see the list below'],
  ];
  return (
    <>
      <PageHead art="report" title="Weekly management report" sub={<>{fmtDate(iso(start))} to {fmtDate(iso(end))} · prepared {fmtDate(iso(today))}</>} actions={<PrintButton />}>
        <div className="figs">{kpis.map(([l, v, n]) => <Fig key={l} v={v} n={<><b>{l}</b><br />{n}</>} />)}</div>
      </PageHead>
      <form className="filters no-print own" action="/reports/weekly"><Link className="btn" href={`/reports/weekly?week=${iso(end - 7 * DAY)}`}><Icon name="left" size={18} /> Week before</Link><label className="row">Week ending<DateBox name="week" className="auto" defaultValue={iso(end)} /></label><button className="btn">Show</button></form>
      <section className="stack lg">
        <div className="card"><div className="sec-head"><h2>Cleared this week ({w.cleared.length})</h2></div>{w.cleared.length === 0 ? <Empty>No files were cleared.</Empty> :
          <Table excel={`Cleared in the week to ${fmtDate(iso(end)).replace(/\//g, '-')}`}><thead><tr><th>File</th><th>Customer</th><th className="r">TEU</th><th>Cleared</th><th>Officer</th></tr></thead><tbody>{w.cleared.map((s) => <tr key={s.id}><td><Link href={`/shipments/${s.id}`} className="mono">{s.file_ref}</Link></td><td>{s.customer_name}</td><td className="r">{s.teu}</td><td>{fmtDate(s.cleared_on)}</td><td>{s.assigned_officer_name ?? '—'}</td></tr>)}</tbody></Table>}</div>
        <div className="card"><div className="sec-head"><h2>Late files now ({late.length})</h2></div>{late.length === 0 ? <Empty>No late files.</Empty> :
          <Table excel="Late files"><thead><tr><th>File</th><th>Customer</th><th>Problem</th></tr></thead><tbody>{late.map(({ s, top }, n) => <tr key={s.id} hidden={n >= 30}><td><Link href={`/shipments/${s.id}`} className="mono">{s.file_ref}</Link></td><td>{s.customer_name}</td><td className="wrap" {...x(top.label, { Why: top.problem })}><Pill cls="bad">{top.label}</Pill> {top.problem}</td></tr>)}</tbody></Table>}{late.length > 30 && <p className="small pad">{late.length - 30} more in the Excel file and in <Link href="/shipments?view=late&sla=bad">Shipments</Link>.</p>}</div>
      </section>
    </>
  );
}
