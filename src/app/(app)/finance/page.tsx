import Link from 'next/link';
import { requireMe } from '@/lib/auth';
import { db } from '@/lib/supabase/server';
import { every, invoiceLate, loadFacts, loadSettings, ok } from '@/lib/data';
import { stageNo } from '@/lib/constants';
import { WORKING, isWorking } from '@/lib/facts';
import { byMonth, converter, lastMonths, sum } from '@/lib/metrics';
import { canSeeBooks } from '@/lib/roles';
import { fmtDate, money, count } from '@/lib/format';
import { Pill, Fig, PageHead, Empty, one, type SP } from '@/components/ui';
import { loadSoa } from '@/lib/soa-data';
import { Table } from '@/components/Table';
import { x } from '@/lib/cells';

export const metadata = { title: 'Finance' };

export default async function FinancePage(props: { searchParams: Promise<SP> }) {
  const searchParams = await props.searchParams;
  const me = await requireMe();
  if (!canSeeBooks(me.profile.role)) return <><PageHead art="invoice" title="Finance" /><section className="card"><Empty icon="lock">This page is only for the Managing Director.</Empty></section></>;
  const [rows, settings, soa, inv] = ok(await Promise.all([loadFacts(), loadSettings(), loadSoa(),
    every((a, b) => db().from('invoices').select('id, invoice_no, amount, amount_paid, currency, fx_rate, due_date, status, shipment_id').eq('archived', false).in('status', ['Issued', 'Part-paid', 'Overdue']).order('due_date', { nullsFirst: false }).order('id').range(a, b))]));
  const good = { amber_pct: 80, red_pct: 65, ...(settings['thresholds.margin'] as { amber_pct?: number; red_pct?: number } | undefined) };
  const cur = one(searchParams.cur) === 'USD' ? 'USD' : 'GHS';
  const conv = converter(settings, cur), m = (v: number) => money(v, cur);
  const rev = sum(rows, (s) => conv(s.revenue, s.currency, s.fx_rate)), cost = sum(rows, (s) => conv(s.cost, s.currency, s.fx_rate));
  const open = rows.filter(isWorking), done = rows.filter((s) => !isWorking(s));
  const invoiced = sum(done, (s) => conv(s.revenue, s.currency, s.fx_rate)), pending = sum(open, (s) => conv(s.revenue, s.currency, s.fx_rate));
  const noPrice = open.filter((s) => !s.revenue).length;
  const owed = inv.map((i) => ({ ...i, left: conv(i.amount - i.amount_paid, i.currency, i.fx_rate), late: invoiceLate(i, settings) })).filter((i) => i.left > 0);
  const round = (v: number) => Math.round(v * 100) / 100;
  const months = byMonth(rows, lastMonths(6), conv);
  const maxM = Math.max(1, ...months.map((x) => Math.max(x.revenue, x.cost)));
  const pipe = WORKING.map((st) => { const l = open.filter((s) => s.status === st); return { st, n: l.length, v: sum(l, (s) => conv(s.revenue, s.currency, s.fx_rate)) }; });
  const maxP = Math.max(1, ...pipe.map((x) => x.v));
  const by = new Map<string, { name: string; files: number; teu: number; rev: number; cost: number }>();
  for (const s of rows) { const c = by.get(s.customer_id) ?? { name: s.customer_name, files: 0, teu: 0, rev: 0, cost: 0 }; c.files++; c.teu += s.teu; c.rev += conv(s.revenue, s.currency, s.fx_rate); c.cost += conv(s.cost, s.currency, s.fx_rate); by.set(s.customer_id, c); }
  const kpis = [
    ['Revenue', m(rev), `${count(rows.length, 'file')} · ${Math.round(sum(rows, (s) => s.teu)).toLocaleString('en-GB')} TEU`], ['Cost', m(cost), 'Actual where known, else estimated'],
    ['Net profit', m(rev - cost), rev ? `Margin ${(((rev - cost) / rev) * 100).toFixed(1)}%` : ''], ['Invoiced files', m(invoiced), `${count(done.length, 'file')} invoiced or closed`],
    ['Not yet invoiced', m(pending), `${count(open.length, 'open file')}${noPrice ? ` · ${noPrice} without a price` : ''}`], ['Customers owe us', m(sum(soa.lines, (l) => conv(l.left, l.currency, l.fx_rate))), 'See Customer SOA', '/statements'],
  ];
  return (
    <>
      <PageHead art="invoice" title="Finance" sub="From invoices and cost lines; where a file has none yet, from the customer’s price list or the register"
        actions={<><nav className="seg" aria-label="Currency">{['GHS', 'USD'].map((c) => <Link key={c} href={`/finance?cur=${c}`} className={cur === c ? 'on' : ''} aria-current={cur === c ? 'true' : undefined}>{c}</Link>)}</nav><Link href="/customers" className="btn">Price lists</Link><a href="/shipments/export?view=all" className="btn">Excel</a></>}>
        <div className="figs six amounts">{kpis.map(([l, v, n, href]) => <Fig key={l} v={v} href={href} n={<><b>{l}</b><br />{n}</>} />)}</div>
      </PageHead>
      <section className="grid-2">
        <div className="card pad stack">
          <div className="row between"><h2>Revenue by month</h2><span className="row"><span className="key">Net profit</span><span className="key two">Cost</span></span></div>
          <div className="cols tall">{months.map((x) => <div key={x.key}><span>{m(x.revenue)}</span><i className="two" title={`${x.label}: revenue ${m(x.revenue)}, cost ${m(x.cost)}`} style={{ height: `${(Math.max(x.revenue, x.cost) / maxM) * 88}%` }}><i style={{ height: `${x.revenue > x.cost ? ((x.revenue - x.cost) / x.revenue) * 100 : 0}%` }} /></i></div>)}</div>
          <div className="col-labels">{months.map((x) => <span key={x.key}>{x.label}</span>)}</div>
          <p className="small muted">By the month the pre-alert came in. This month is up to today.</p>
        </div>
        <div className="card pad stack">
          <div><h2>Not yet invoiced, by stage</h2><p className="small muted">{m(pending)} of work in open files. Invoice the released and delivered files first.</p></div>
          {pipe.map((x) => <Link key={x.st} href={`/shipments?status=${encodeURIComponent(x.st)}`} className="hbar"><span>{x.st} <span className="xs muted">· {x.n}</span></span><span className="bar"><span className={stageNo(x.st) >= stageNo('Released') ? '' : 'two'} style={{ width: `${(x.v / maxP) * 100}%` }} /></span><span>{m(x.v)}</span></Link>)}
          <p className="row"><span className="key">Ready to invoice</span><span className="key two">Still in progress</span></p>
        </div>
      </section>
      {owed.length > 0 && <section className="card"><div className="sec-head"><h2>Invoices to collect</h2><Link href="/payments#invoices" className="small">Payments</Link></div>
        <Table excel={`Invoices to collect, ${cur}`}><thead><tr><th>Invoice</th><th>Customer</th><th>Due</th><th className="r">Still to pay</th></tr></thead><tbody>{owed.map((i, n) => { const s = rows.find((r) => r.id === i.shipment_id); return <tr key={i.id} hidden={n >= 15}><td><Link className="mono" href={`/shipments/${i.shipment_id}?tab=money`}>{i.invoice_no}</Link></td><td>{s?.customer_name}</td><td {...x(i.due_date, { 'Days late': i.late?.days })}>{fmtDate(i.due_date)}{i.late && <> <Pill cls={i.late.cls}>{i.late.days} days late</Pill></>}</td><td className="r" {...x(round(i.left))}>{m(i.left)}</td></tr>; })}</tbody></Table>{owed.length > 15 && <p className="small pad">The first 15 of {owed.length}. The Excel file holds all of them.</p>}</section>}
      <section className="card"><div className="sec-head"><h2>Profit by customer</h2><span className="small muted">{by.size} customers</span></div>
        {by.size === 0 ? <Empty>No files yet.</Empty> : <Table excel={`Profit by customer, ${cur}`}>
          <thead><tr><th>Customer</th><th className="r">Files</th><th className="r">TEU</th><th className="r">Revenue</th><th className="r">Net profit</th><th>Margin</th><th className="r">Revenue / TEU</th></tr></thead>
          <tbody>{[...by].sort((a, b) => b[1].rev - a[1].rev).map(([id, c]) => { const mg = c.rev ? Math.round(((c.rev - c.cost) / c.rev) * 100) : null; return (
            <tr key={id} className="hover"><td><Link href={`/customers/${id}`} className="go">{c.name}</Link></td><td className="r">{c.files}</td><td className="r">{Math.round(c.teu)}</td><td className="r" {...x(round(c.rev))}>{m(c.rev)}</td><td className="r" {...x(round(c.rev - c.cost))}>{m(c.rev - c.cost)}</td>
              <td>{mg === null ? '—' : <span className="row nowrap"><span className="bar cell"><span className={mg >= good.amber_pct ? 'ok' : mg >= good.red_pct ? 'warn' : 'bad'} style={{ width: `${Math.max(0, mg)}%` }} /></span><span>{mg}%</span></span>}</td><td className="r" {...x(c.teu ? round(c.rev / c.teu) : null)}>{c.teu ? m(c.rev / c.teu) : '—'}</td></tr>); })}</tbody></Table>}</section>
    </>
  );
}
