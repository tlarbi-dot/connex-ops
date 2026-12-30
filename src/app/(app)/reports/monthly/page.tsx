import Link from 'next/link';
import { requireMe } from '@/lib/auth';
import { db } from '@/lib/supabase/server';
import { every, loadFacts, loadSettings } from '@/lib/data';
import { converter } from '@/lib/metrics';
import { byCustomer, growth, monthName, monthsOf, monthStats, shiftMonth, shortMoney } from '@/lib/monthly';
import { targets } from '@/lib/sla';
import { canSeeFinance } from '@/lib/roles';
import { count, money } from '@/lib/format';
import { x } from '@/lib/cells';
import { Icon } from '@/components/Icon';
import { PrintButton } from '@/components/PrintButton';
import { Empty, Fig, PageHead, Pill, StageMini, one, type SP } from '@/components/ui';
import { Table } from '@/components/Table';
import { Pickers } from './Pickers';

export const metadata = { title: 'Monthly dashboard' };

const round = (v: number) => Math.round(v * 100) / 100;
const pct = (v: number | null) => (v === null ? '—' : `${v.toFixed(1)}%`);

/** One month of the company, or of one customer: volume, money, margin and speed, next to the month before. */
export default async function MonthlyPage(props: { searchParams: Promise<SP> }) {
  const searchParams = await props.searchParams;
  const me = await requireMe();
  if (!canSeeFinance(me.profile.role)) return <><PageHead art="chart" title="Monthly dashboard" /><section className="card"><Empty icon="lock">The monthly dashboard shows prices and margin. It is for managers and the finance desk.</Empty></section></>;
  const [all, settings, actual] = await Promise.all([loadFacts(), loadSettings(),
    every((a, b) => db().from('shipments').select('id').eq('archived', false).not('actual_cost', 'is', null).order('id').range(a, b))]);
  const cfg = targets(settings), good = { amber_pct: 80, red_pct: 65, ...(settings['thresholds.margin'] as { amber_pct?: number; red_pct?: number } | undefined) };
  const tone = (m: number) => (m >= good.amber_pct ? 'ok' : m >= good.red_pct ? 'warn' : 'bad');
  const cur = one(searchParams.cur) === 'GHS' ? 'GHS' : 'USD', conv = converter(settings, cur), m = (v: number) => money(v, cur);
  const known = new Set(actual.map((s) => s.id));

  const today = new Date().toISOString().slice(0, 10), months = monthsOf(all, today);
  const key = months.find((k) => k === one(searchParams.m)) ?? months[0]!, before = shiftMonth(key, -1);
  const names = [...new Map(all.map((s) => [s.customer_id, s.customer_name]))].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label));
  const customer = names.find((c) => c.value === one(searchParams.customer));
  const rows = customer ? all.filter((s) => s.customer_id === customer.value) : all;
  const to = (o: { m?: string; cur?: string; customer?: string | null }) => { const c = o.customer === undefined ? customer?.value : o.customer; return `/reports/monthly?${new URLSearchParams({ m: o.m ?? key, cur: o.cur ?? cur, ...(c && { customer: c }) })}`; };

  // This month is not over: it is compared with the same days of the month before.
  const running = key === today.slice(0, 7), day = running ? Number(today.slice(8)) : 31;
  const stats = (r: typeof rows, k = key, d = 31) => monthStats(r, k, conv, cfg, (s) => known.has(s.id), d);
  const now = stats(rows), then = stats(rows, before, day), hasBefore = months.includes(before);
  const lastDay = new Date(Date.UTC(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, 0)).getUTCDate();
  const beforeName = day < lastDay ? `1–${day} ${monthName(before, false)}` : monthName(before, false);
  const change = (a: number, b: number) => { const g = growth(a, b); return !hasBefore ? '' : g === null ? `None in ${beforeName}` : Math.abs(g) < 0.5 ? `Same as ${beforeName}` : `${g > 0 ? '▲' : '▼'} ${Math.abs(g).toFixed(0)}% on ${beforeName}`; };

  const trend = months.filter((k) => k <= key).slice(0, 12).reverse().map((k) => ({ key: k, label: monthName(k).slice(0, 3), ...stats(rows, k) }));
  const top = Math.max(1, ...trend.map((t) => Math.max(t.revenue, t.cost))), topM = Math.max(1, ...trend.map((t) => t.margin ?? 0)), topF = Math.max(1, ...trend.map((t) => Math.max(t.files.length, t.cleared.length)));

  const was = new Map(byCustomer(rows, (r) => stats(r, before, day)).map((c) => [c.id, c]));
  const list = byCustomer(rows, (r) => stats(r)), paying = list.filter((c) => c.margin !== null);
  const priced = paying.filter((c) => !c.noCost), byMargin = [...priced].sort((a, b) => b.margin! - a.margin!);
  const share = now.revenue ? (paying.slice(0, 3).reduce((a, c) => a + c.revenue, 0) / now.revenue) * 100 : null;
  const firstMonth = new Map<string, string>();
  for (const k of [...months].reverse()) for (const s of stats(all, k).files) if (!firstMonth.has(s.customer_id)) firstMonth.set(s.customer_id, k);
  const fresh = list.filter((c) => firstMonth.get(c.id) === key);
  const moves = list.map((c) => ({ name: c.name, d: c.revenue - (was.get(c.id)?.revenue ?? 0) }));
  for (const [id, c] of was) if (!list.some((l) => l.id === id)) moves.push({ name: c.name, d: -c.revenue });
  const up = [...moves].sort((a, b) => b.d - a.d)[0], down = [...moves].sort((a, b) => a.d - b.d)[0];
  const profits = [...paying].sort((a, b) => b.profit - a.profit), shown = profits.slice(0, 8), rest = profits.slice(8), topP = Math.max(1, ...shown.map((c) => Math.abs(c.profit)));
  const services = [...new Set(now.files.map((s) => s.service_type))].map((sv) => ({ sv, ...stats(now.files.filter((s) => s.service_type === sv)) })).sort((a, b) => b.files.length - a.files.length);
  const withPrice = now.files.length - now.noPrice;

  const short: React.ReactNode[] = [];
  if (!customer) {
    if (paying[0]) short.push(<><b>{paying[0].name}</b> brought in the most: {m(paying[0].revenue)}{now.revenue ? `, ${((paying[0].revenue / now.revenue) * 100).toFixed(0)}% of the month` : ''}.</>);
    if (byMargin.length > 1) short.push(<>Best margin: <b>{byMargin[0]!.name}</b>, {pct(byMargin[0]!.margin)}. Lowest: <b>{byMargin.at(-1)!.name}</b>, {pct(byMargin.at(-1)!.margin)}.</>);
    if (hasBefore && up && up.d > 0.5) short.push(<>Grew the most: <b>{up.name}</b>, {m(up.d)} more than in {beforeName}.</>);
    if (hasBefore && down && down.d < -0.5) short.push(<>Fell the most: <b>{down.name}</b>, {m(-down.d)} less than in {beforeName}.</>);
  }
  if (now.arrivalToClear.avg !== null) short.push(<>Files cleared in {monthName(key, false)} took <b>{now.arrivalToClear.avg.toFixed(1)} days</b> from arrival, target {cfg.arrivalToClearDays}.</>);

  const facts: [string, React.ReactNode][] = [
    ['Files cleared', now.cleared.length], ['Files delivered', now.delivered], ['Files invoiced', now.invoiced],
    [`Cleared within ${cfg.clearanceHours} h of the trucks`, now.onTime.pct === null ? '—' : <>{pct(now.onTime.pct)} <span className="xs muted">{now.onTime.ok} of {now.onTime.n}, goal {cfg.onTimePct}%</span></>],
    ['Arrival to cleared', now.arrivalToClear.avg === null ? '—' : <>{now.arrivalToClear.avg.toFixed(1)} days <span className="xs muted">{count(now.arrivalToClear.n, 'file')}</span></>],
    ['Cleared to invoiced', now.clearToInvoice.avg === null ? '—' : <>{now.clearToInvoice.avg.toFixed(1)} days <span className="xs muted">{count(now.clearToInvoice.n, 'file')}</span></>],
    ['Revenue per file', withPrice ? <>{m(now.revenue / withPrice)} <span className="xs muted">files with a price</span></> : '—'], ['Net profit per file', withPrice ? m(now.profit / withPrice) : '—'],
    ['Revenue per TEU', now.teu ? m(now.revenue / now.teu) : '—'], ['TEU per file', now.files.length ? (now.teu / now.files.length).toFixed(1) : '—'],
    ...(customer ? [] : [['Customers with files', now.customers], ['Three biggest customers', share === null ? '—' : `${share.toFixed(0)}% of revenue`],
      ['New customers', key === months.at(-1) ? '—' : fresh.length ? <>{fresh.length} <span className="xs muted">{fresh.slice(0, 4).map((c) => c.name).join(', ')}{fresh.length > 4 ? ` and ${fresh.length - 4} more` : ''}</span></> : 'None']] as [string, React.ReactNode][]),
  ];
  const margin = (v: number | null) => v === null ? '—' : <span className="row nowrap"><span className="bar cell"><span className={tone(v)} style={{ width: `${Math.max(0, Math.min(100, v))}%` }} /></span><span>{v.toFixed(1)}%</span></span>;

  return (
    <>
      <PageHead art="chart" title={customer ? customer.label : 'Monthly dashboard'} crumb={customer && <Link href={to({ customer: null })}>Monthly dashboard, all customers</Link>}
        sub={<>{monthName(key)}{running && ', up to today'} · files that came in this month, by pre-alert date</>}
        actions={<>
          {months.includes(before) && <Link href={to({ m: before })} className="btn icon prev" aria-label={`Show ${monthName(before)}`}><Icon name="right" /></Link>}
          <Pickers months={months.map((k) => ({ value: k, label: monthName(k) }))} customers={names} month={key} customer={customer?.value ?? ''} cur={cur}>
            {key !== months[0] && <Link href={to({ m: shiftMonth(key, 1) })} className="btn icon" aria-label={`Show ${monthName(shiftMonth(key, 1))}`}><Icon name="right" /></Link>}
          </Pickers>
          <nav className="seg" aria-label="Currency">{['USD', 'GHS'].map((c) => <Link key={c} href={to({ cur: c })} className={cur === c ? 'on' : ''} aria-current={cur === c ? 'true' : undefined}>{c}</Link>)}</nav><PrintButton /></>}>
        <div className="figs six">
          <Fig v={now.files.length} n={<><b>Files in</b><br />{change(now.files.length, then.files.length)}</>} />
          <Fig v={Math.round(now.teu).toLocaleString('en-GB')} n={<><b>TEU</b><br />{change(now.teu, then.teu)}</>} />
          <Fig v={m(now.revenue)} n={<><b>Revenue</b><br />{change(now.revenue, then.revenue)}</>} />
          <Fig v={m(now.cost)} n={<><b>Cost</b><br />{change(now.cost, then.cost)}</>} />
          <Fig v={m(now.profit)} n={<><b>Net profit</b><br />{change(now.profit, then.profit)}</>} />
          <Fig v={pct(now.margin)} n={<><b>Margin</b><br />{hasBefore && then.margin !== null ? `${pct(then.margin)} in ${beforeName}` : ''}</>} />
        </div>
      </PageHead>

      {now.files.length > 0 && (now.actualCost < now.files.length || now.noPrice > 0 || now.noCost > 0) && <div className="callout orange"><Icon name="alert" /><span>
        <strong>How sure is the margin?</strong> {now.actualCost === 0 ? 'No file of this month has actual costs yet, so the margin uses the estimated cost.' : now.actualCost < now.files.length ? `${now.actualCost} of ${count(now.files.length, 'file')} have actual costs. The others use the estimated cost.` : 'All files have actual costs.'}
        {now.noPrice > 0 && ` ${count(now.noPrice, 'file has', 'files have')} no price yet and count${now.noPrice === 1 ? 's' : ''} as zero revenue.`}
        {now.noCost > 0 && ` ${count(now.noCost, 'file has', 'files have')} a price but no cost, so the margin looks better than it is.`}</span></div>}

      <section className="grid-2">
        <div className="card pad stack">
          <div className="row between"><h2>Revenue by month</h2><span className="row"><span className="key">Net profit</span><span className="key two">Cost</span></span></div>
          <div className="months-wrap"><div>
            <div className="cols tall">{trend.map((t) => <div key={t.key}><span>{shortMoney(t.revenue, cur)}</span><i className="two" title={`${monthName(t.key)}: revenue ${m(t.revenue)}, cost ${m(t.cost)}, net profit ${m(t.profit)}`} style={{ height: `${(Math.max(t.revenue, t.cost) / top) * 88}%` }}><i style={{ height: `${t.revenue > t.cost ? (t.profit / t.revenue) * 100 : 0}%` }} /></i></div>)}</div>
            <div className="col-labels">{trend.map((t) => <span key={t.key}><Link href={to({ m: t.key })} className={t.key === key ? 'strong' : ''} aria-label={`Show ${monthName(t.key)}`}>{t.label}</Link></span>)}</div></div></div>
          <p className="small muted">Click a month to open it.{running && ' This month is up to today.'}</p>
        </div>
        <div className="card pad stack">
          <div><h2>Margin by month</h2><p className="small muted">Net profit as a part of revenue. Aim: {good.amber_pct}% or more; below {good.red_pct}% is red.</p></div>
          <div className="months-wrap"><div>
            <div className="cols tall">{trend.map((t) => <div key={t.key}><span>{t.margin === null ? '—' : `${t.margin.toFixed(0)}%`}</span><i className={t.margin === null ? '' : tone(t.margin)} title={`${monthName(t.key)}: margin ${pct(t.margin)}`} style={{ height: `${(Math.max(0, t.margin ?? 0) / topM) * 88}%` }} /></div>)}</div>
            <div className="col-labels">{trend.map((t) => <span key={t.key}><Link href={to({ m: t.key })} className={t.key === key ? 'strong' : ''} aria-label={`Show ${monthName(t.key)}`}>{t.label}</Link></span>)}</div></div></div>
        </div>
      </section>

      {short.length > 0 && <section className="card pad stack"><h2>{monthName(key, false)} in short</h2><ul className="short">{short.map((s, i) => <li key={i}>{s}</li>)}</ul></section>}

      {!customer && <section className="card">
        <div className="sec-head"><h2>Performance per customer</h2><span className="small muted">{count(list.length, 'customer')} · click a name for the customer’s own months</span></div>
        <div className="pad-x"><p className="small muted">Change: revenue against {beforeName}. In {cfg.clearanceHours} h: files cleared within {cfg.clearanceHours} hours of the trucks. Days to clear: from arrival, on average.</p></div>
        {list.length ? <Table excel={`Customers ${monthName(key)}, ${cur}`}>
          <thead><tr><th>Customer</th><th className="r">Files in</th><th className="r">TEU</th><th className="r">Revenue</th><th className="r">Net profit</th><th>Margin</th><th className="r">Change</th><th className="r">Cleared</th><th className="r">In {cfg.clearanceHours} h</th><th className="r">Days to clear</th></tr></thead>
          <tbody>{list.map((c) => { const old = was.get(c.id)?.revenue ?? 0, g = growth(c.revenue, old); return (
            <tr key={c.id} className="hover"><td><Link href={to({ customer: c.id })} className="go">{c.name}</Link></td><td className="r">{c.files.length}</td><td className="r">{Math.round(c.teu)}</td>
              <td className="r" {...x(round(c.revenue), { Cost: round(c.cost) })}>{c.revenue ? m(c.revenue) : '—'}</td><td className="r" {...x(round(c.profit))}>{c.revenue || c.cost ? m(c.profit) : '—'}</td>
              <td {...x(c.margin === null ? null : round(c.margin), { 'Files without cost': c.noCost, 'Files without price': c.noPrice })}>{margin(c.margin)}{c.noCost > 0 && <div><Pill cls="warn">{count(c.noCost, 'file')} without cost</Pill></div>}</td>
              <td className="r" {...x(g === null ? null : round(g))}>{!hasBefore || (!old && !c.revenue) ? '—' : g === null ? (firstMonth.get(c.id) === key ? 'New' : 'Back again') : `${g > 0 ? '+' : g < 0 ? '−' : ''}${Math.abs(g).toFixed(0)}%`}</td>
              <td className="r">{c.cleared.length}</td><td className="r" {...x(c.onTime.pct === null ? null : round(c.onTime.pct))}>{c.onTime.pct === null ? '—' : `${c.onTime.pct.toFixed(0)}%`}</td>
              <td className="r" {...x(c.arrivalToClear.avg === null ? null : round(c.arrivalToClear.avg))}>{c.arrivalToClear.avg === null ? '—' : `${c.arrivalToClear.avg.toFixed(1)} d`}</td></tr>); })}</tbody>
        </Table> : <Empty>No files came in or were cleared in {monthName(key)}.</Empty>}
      </section>}

      <section className="grid-2">
        <div className="card pad stack"><h2>Statistics of {monthName(key)}</h2>
          <dl className="kv">{facts.map(([k, v]) => <div key={k} className="contents"><dt>{k}</dt><dd>{v}</dd></div>)}</dl></div>
          {!customer && shown.length > 0 && <div className="card pad stack"><h2>Net profit by customer</h2>
            {shown.map((c) => <Link key={c.id} href={to({ customer: c.id })} className="hbar" title={`${c.name}: ${m(c.profit)}, margin ${pct(c.margin)}`}><span>{c.name}</span><span className="bar"><span className={c.profit < 0 ? 'bad' : ''} style={{ width: `${(Math.abs(c.profit) / topP) * 100}%` }} /></span><span>{m(c.profit)}</span></Link>)}
            {rest.length > 0 && <p className="small muted">{count(rest.length, 'other customer')} together: {m(rest.reduce((a, c) => a + c.profit, 0))}.</p>}</div>}
          <div className="card pad stack">
            <div className="row between"><h2>Files in and cleared</h2><span className="row"><span className="key">In</span><span className="key two">Cleared</span></span></div>
            {trend.map((t) => <div key={t.key} className="hbar pair" title={`${monthName(t.key)}: ${t.files.length} in, ${t.cleared.length} cleared`}><span>{monthName(t.key)}</span>
              <span><span className="bar"><span style={{ width: `${(t.files.length / topF) * 100}%` }} /></span><span className="bar"><span className="two" style={{ width: `${(t.cleared.length / topF) * 100}%` }} /></span></span><span>{t.files.length}<br />{t.cleared.length}</span></div>)}
          </div>
      {services.length > 0 && <section className="card"><div className="sec-head"><h2>By service</h2></div>
        <Table excel={`Services ${monthName(key)}, ${cur}`}><thead><tr><th>Service</th><th className="r">Files in</th><th className="r">TEU</th><th className="r">Revenue</th><th className="r">Net profit</th><th>Margin</th></tr></thead>
          <tbody>{services.map((s) => <tr key={s.sv}><td>{s.sv}</td><td className="r">{s.files.length}</td><td className="r">{Math.round(s.teu)}</td><td className="r" {...x(round(s.revenue))}>{m(s.revenue)}</td><td className="r" {...x(round(s.profit))}>{m(s.profit)}</td><td {...x(s.margin === null ? null : round(s.margin))}>{margin(s.margin)}</td></tr>)}</tbody></Table></section>}
      </section>

      {customer && <section className="card"><div className="sec-head"><h2>Files of {monthName(key)}</h2><Link href={`/customers/${customer.value}`} className="small">Customer page</Link></div>
        {now.files.length ? <Table excel={`${customer.label} ${monthName(key)}, ${cur}`}><thead><tr><th>File</th><th>Cargo</th><th>Stage</th><th className="r">TEU</th><th className="r">Revenue</th><th className="r">Net profit</th></tr></thead>
          <tbody>{now.files.map((s) => { const r = conv(s.revenue, s.currency, s.fx_rate), c = conv(s.cost, s.currency, s.fx_rate); return <tr key={s.id} className="hover"><td><Link className="mono go" href={`/shipments/${s.id}`}>{s.file_ref}</Link></td><td className="wrap">{s.cargo_description ?? '—'}</td><td><StageMini status={s.status} /> <span className="small">{s.status}</span></td><td className="r">{Math.round(s.teu)}</td>
            <td className="r" {...x(s.revenue ? round(r) : null, { Cost: s.cost ? round(c) : null })}>{s.revenue ? m(r) : 'No price'}</td><td className="r" {...x(s.revenue ? round(r - c) : null)}>{s.revenue ? <>{m(r - c)}{!s.cost && <div className="xs muted">no cost yet</div>}</> : '—'}</td></tr>; })}</tbody></Table> : <Empty>No files of this customer came in this month.</Empty>}</section>}

      <section className="card"><div className="sec-head"><h2>Month by month</h2></div>
        <Table excel={`Month by month${customer ? ` ${customer.label}` : ''}, ${cur}`}><thead><tr><th>Month</th><th className="r">Files in</th><th className="r">TEU</th>{!customer && <th className="r">Customers</th>}<th className="r">Cleared</th><th className="r">Invoiced</th><th className="r">Revenue</th><th className="r">Net profit</th><th>Margin</th><th className="r">Arrival to cleared</th></tr></thead>
          <tbody>{[...trend].reverse().map((t) => <tr key={t.key} className="hover"><td><Link href={to({ m: t.key })} className="go">{monthName(t.key)}</Link></td><td className="r">{t.files.length}</td><td className="r">{Math.round(t.teu)}</td>{!customer && <td className="r">{t.customers}</td>}<td className="r">{t.cleared.length}</td><td className="r">{t.invoiced}</td>
            <td className="r" {...x(round(t.revenue), { Cost: round(t.cost) })}>{m(t.revenue)}</td><td className="r" {...x(round(t.profit))}>{m(t.profit)}</td><td {...x(t.margin === null ? null : round(t.margin))}>{margin(t.margin)}</td><td className="r" {...x(t.arrivalToClear.avg === null ? null : round(t.arrivalToClear.avg))}>{t.arrivalToClear.avg === null ? '—' : `${t.arrivalToClear.avg.toFixed(1)} d`}</td></tr>)}</tbody></Table></section>
      <p className="small muted">Files in, TEU and money count the files that came in during the month, as on the Finance page. Cleared, delivered, invoiced and the number of days count what was done during the month, whenever the file came in. Amounts use the exchange rate of each file.</p>
    </>
  );
}
