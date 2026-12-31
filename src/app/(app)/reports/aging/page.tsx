import Link from 'next/link';
import { requireMe } from '@/lib/auth';
import { loadFacts, loadSettings } from '@/lib/data';
import { aged, BANDS, bandOf, KINDS, LIMIT, type Aged, type Kind } from '@/lib/aging';
import { converter } from '@/lib/metrics';
import { canSeePrices } from '@/lib/roles';
import { count, fmtDate, money } from '@/lib/format';
import { x } from '@/lib/cells';
import { Choose } from '@/components/Choose';
import { PrintButton } from '@/components/PrintButton';
import { Empty, Fig, PageHead, Person, Pill, one, type SP } from '@/components/ui';
import { Table } from '@/components/Table';

export const metadata = { title: 'Aging report' };

const tone = (d: number) => (d > 60 ? 'bad' : d > LIMIT ? 'warn' : 'ok');

/** Files that wait longer than 30 days: not cleared, not invoiced, not closed, or not touched. */
export default async function AgingPage(props: { searchParams: Promise<SP> }) {
  const sp = await props.searchParams, me = await requireMe(), prices = canSeePrices(me.profile.role), today = new Date().toISOString().slice(0, 10);
  const [facts, settings] = await Promise.all([loadFacts(), loadSettings()]), conv = converter(settings, 'GHS'), open = facts.filter((s) => s.status !== 'Closed');
  const opts = (id: (s: (typeof facts)[number]) => string | null, label: (s: (typeof facts)[number]) => string | null) => [...new Map(open.flatMap((s) => { const v = id(s); return v ? [[v, label(s) ?? '—'] as const] : []; }))].map(([value, l]) => ({ value, label: l })).sort((a, b) => a.label.localeCompare(b.label));
  const customers = opts((s) => s.customer_id, (s) => s.customer_name), officers = opts((s) => s.assigned_officer_id, (s) => s.assigned_officer_name);
  const customer = customers.find((c) => c.value === one(sp.customer)), officer = officers.find((c) => c.value === one(sp.officer));
  const all = open.filter((s) => (!customer || s.customer_id === customer.value) && (!officer || s.assigned_officer_id === officer.value)).flatMap((s) => aged(s, today)), old = all.filter((r) => r.days > LIMIT);

  const kind = KINDS.find((k) => k.key === one(sp.k)) ?? KINDS[0], band = BANDS.find((b) => b.key === one(sp.b));
  const to = (o: Record<string, string | undefined>) => `/reports/aging?${new URLSearchParams(Object.entries({ k: kind.key, b: band?.key, customer: customer?.value, officer: officer?.value, ...o }).filter((e): e is [string, string] => !!e[1]))}`;
  const of = (k: Kind, b?: string) => all.filter((r) => r.kind === k && (b ? bandOf(r.days) === b : r.days > LIMIT));
  const list = of(kind.key, band?.key).sort((a, b) => b.days - a.days), top = (k: Kind) => Math.max(1, ...BANDS.map((b) => of(k, b.key).length));
  const worth = (r: Aged) => conv(r.s.revenue, r.s.currency, r.s.fx_rate);
  const group = (key: (r: Aged) => string) => [...new Set(old.map(key))].map((n) => { const l = old.filter((r) => key(r) === n); return { n, by: KINDS.map((k) => l.filter((r) => r.kind === k.key).length), files: new Set(l.map((r) => r.s.id)).size }; }).sort((a, b) => b.files - a.files || a.n.localeCompare(b.n));
  const summary = (title: string, rows: ReturnType<typeof group>, col: string) => <div className="card tight"><div className="sec-head"><h2>{title}</h2><span className="small muted">Over {LIMIT} days</span></div>
    <Table excel={title} keep><thead><tr><th>{col}</th>{KINDS.map((k) => <th key={k.key} className="r">{k.short}</th>)}<th className="r">Files</th></tr></thead><tbody>{rows.map((r) => <tr key={r.n}><td>{r.n}</td>{r.by.map((v, i) => <td key={i} className="r">{v || '—'}</td>)}<td className="r strong">{r.files}</td></tr>)}</tbody></Table></div>;

  return (
    <>
      <PageHead art="chart" title="Aging report" sub={`Files that wait longer than ${LIMIT} days, on ${fmtDate(today)}`} actions={<>
        <Choose label="Customer" name="customer" value={customer?.value ?? ''} base={to({ customer: undefined })} all="All customers" options={customers} />
        <Choose label="Officer" name="officer" value={officer?.value ?? ''} base={to({ officer: undefined })} all="All officers" options={officers} /><PrintButton /></>}>
        <div className="figs">
          {KINDS.map((k) => <Fig key={k.key} v={of(k.key).length} bad={of(k.key).length > 0} n={<><b>{k.title}</b><br />over {LIMIT} days</>} href={to({ k: k.key, b: undefined })} />)}
          <Fig v={new Set(old.map((r) => r.s.id)).size} n={<><b>Files in all</b><br />each counted once</>} />
        </div>
      </PageHead>

      <section className="grid-2">{KINDS.map((k) => <div key={k.key} className="card pad stack"><div><h2>{k.title}</h2><p className="small muted">{k.how}</p></div>
        <div><div className="cols">{BANDS.map((b) => { const v = of(k.key, b.key).length; return <div key={b.key}><span>{v}</span><i className={b.from > 60 ? 'bad' : b.from > LIMIT ? 'warn' : 'ok'} title={`${b.title}: ${v}`} style={{ height: `${(v / top(k.key)) * 88}%` }} /></div>; })}</div>
          <div className="col-labels">{BANDS.map((b) => <span key={b.key}><Link href={to({ k: k.key, b: b.key })} className={kind.key === k.key && band?.key === b.key ? 'strong' : ''} aria-label={`Show ${k.title}, ${b.title}`}>{b.title.replace(' days', '')}</Link></span>)}</div></div></div>)}</section>

      <section className="card"><div className="sec-head"><h2>{kind.title}: {band ? band.title.toLowerCase() : `over ${LIMIT} days`}</h2><span className="small muted">{count(list.length, 'file')}, oldest first</span></div>
        <div className="pad-x row"><nav className="seg" aria-label="Files that are">{KINDS.map((k) => <Link key={k.key} href={to({ k: k.key })} className={k.key === kind.key ? 'on' : ''} aria-current={k.key === kind.key ? 'true' : undefined}>{k.title}</Link>)}</nav>
          <nav className="seg" aria-label="Age"><Link href={to({ b: undefined })} className={band ? '' : 'on'}>All over {LIMIT}</Link>{BANDS.map((b) => <Link key={b.key} href={to({ b: b.key })} className={band?.key === b.key ? 'on' : ''}>{b.title}</Link>)}</nav></div>
        {list.length ? <Table excel={`Aging ${kind.title} ${band?.title ?? `over ${LIMIT} days`}`}><thead><tr><th>File</th><th>Customer</th><th>BL / AWB</th><th>Status</th><th>Since</th><th className="r">Days</th><th>Last activity</th><th>Next action</th><th>Officer</th>{prices && <th className="r">Value (GHS)</th>}</tr></thead>
          <tbody>{list.map((r) => <tr key={r.s.id} className="hover"><td><Link href={`/shipments/${r.s.id}`} className="go mono">{r.s.file_ref}</Link>{r.s.register_no && <div className="xs muted">{r.s.register_no}</div>}</td><td>{r.s.customer_name}</td><td className="mono small">{r.s.bl_or_awb_no ?? '—'}</td><td><Pill v={r.s.status} /></td>
            <td {...x(r.since, { 'Counted from': r.basis })}>{fmtDate(r.since)}<div className="xs muted">{r.basis}</div></td><td className="r" {...x(r.days)}><Pill cls={tone(r.days)}>{r.days}</Pill></td><td {...x(r.s.last_activity_at)}>{fmtDate(r.s.last_activity_at)}</td>
            <td className="wrap small">{r.s.blocked_reason ?? r.s.waiting_on ?? r.s.delay_reason ?? r.s.next_action ?? '—'}</td><td><Person name={r.s.assigned_officer_name} /></td>{prices && <td className="r" {...x(Math.round(worth(r) * 100) / 100 || null)}>{worth(r) ? money(worth(r)) : '—'}</td>}</tr>)}</tbody></Table>
          : <Empty icon="done">No files here.</Empty>}</section>

      {old.length > 0 && <section className="grid-2">{summary('Aging per customer', group((r) => r.s.customer_name), 'Customer')}{summary('Aging per officer', group((r) => r.s.assigned_officer_name ?? 'Nobody yet'), 'Officer')}</section>}
    </>
  );
}
