import Link from 'next/link';
import { requireMe } from '@/lib/auth';
import { loadSettings } from '@/lib/data';
import { BANDS } from '@/lib/aging';
import { converter, sum } from '@/lib/metrics';
import { canSeeBooks } from '@/lib/roles';
import { owedBy, type SoaLine } from '@/lib/soa';
import { loadSoa } from '@/lib/soa-data';
import { count, exact, money } from '@/lib/format';
import { x } from '@/lib/cells';
import { Empty, Fig, PageHead, one, type SP } from '@/components/ui';
import { Table } from '@/components/Table';

export const metadata = { title: 'Customer SOA' };
const round = (v: number) => Math.round(v * 100) / 100;

/** What every customer owes, and how old it is. */
export default async function Statements(props: { searchParams: Promise<SP> }) {
  const sp = await props.searchParams, me = await requireMe();
  if (!canSeeBooks(me.profile.role)) return <><PageHead art="invoice" title="Customer SOA" /><section className="card"><Empty icon="lock">This page is only for the Managing Director.</Empty></section></>;
  const [{ lines, noPrice }, settings] = await Promise.all([loadSoa(), loadSettings()]);
  const cur = one(sp.cur) === 'GHS' ? 'GHS' : 'USD', conv = converter(settings, cur), m = (v: number) => money(v, cur), left = (xs: SoaLine[]) => round(sum(xs, (l) => conv(l.left, l.currency, l.fx_rate)));
  const by = new Map<string, { name: string; lines: SoaLine[] }>();
  for (const l of lines) { const c = by.get(l.file.customer_id) ?? { name: l.file.customer_name, lines: [] }; c.lines.push(l); by.set(l.file.customer_id, c); }
  for (const f of noPrice) if (!by.has(f.customer_id)) by.set(f.customer_id, { name: f.customer_name, lines: [] });
  const list = [...by].map(([id, c]) => ({ id, ...c, open: c.lines.filter((l) => l.left > 0), owed: left(c.lines) })).sort((a, b) => b.owed - a.owed || a.name.localeCompare(b.name));
  const total = left(lines), open = lines.filter((l) => l.left > 0), band = (xs: SoaLine[], k: string) => left(xs.filter((l) => l.band === k));
  return (
    <>
      <PageHead art="invoice" title="Customer SOA" sub="Statement of account: what each customer owes the company. Open a customer to see the statement, print it or record a payment."
        actions={<nav className="seg" aria-label="Currency">{['USD', 'GHS'].map((c) => <Link key={c} href={`/statements?cur=${c}`} className={cur === c ? 'on' : ''} aria-current={cur === c ? 'true' : undefined}>{c}</Link>)}</nav>}>
        <div className="figs amounts">
          <Fig v={m(total)} n={<><b>Customers owe us</b><br />{count(list.filter((c) => c.owed > 0).length, 'customer')} · {count(open.length, 'unpaid line')}</>} />
          {BANDS.map((b) => <Fig key={b.key} v={m(band(lines, b.key))} n={<><b>{b.title}</b><br />{count(open.filter((l) => l.band === b.key).length, 'unpaid line')}</>} bad={b.key === '91' && band(lines, b.key) > 0} />)}
        </div>
      </PageHead>
      <div className="callout no-print"><div className="stack xs-gap"><strong>How this is counted</strong>
        <span>Every file that is Invoiced or Closed counts as not paid until you record the payment. For a file without an invoice in the app, the price of the file is used. The days count from the invoice date.</span></div></div>
      <section className="card"><div className="sec-head"><h2>Owed by customer</h2><span className="small muted">In {cur}</span></div>
        {!list.length ? <Empty icon="report">No invoiced files yet.</Empty> : <Table excel={`Customer SOA, ${cur}`}>
          <thead><tr><th>Customer</th><th className="r">Unpaid</th>{BANDS.map((b) => <th key={b.key} className="r">{b.title}</th>)}<th className="r">Total owed</th></tr></thead>
          <tbody>{list.map((c) => { const own = owedBy(c.lines), none = noPrice.filter((f) => f.customer_id === c.id).length; return (
            <tr key={c.id} className="hover"><td {...x(c.name)}><Link className="go" href={`/statements/${c.id}`}>{c.name}</Link>{none > 0 && <div className="xs muted">{count(none, 'file')} without a price, not counted</div>}</td><td className="r">{c.open.length}</td>
              {BANDS.map((b) => { const v = band(c.lines, b.key); return <td key={b.key} className="r" {...x(v)}>{v ? m(v) : <span className="muted">—</span>}</td>; })}
              <td className="r" {...x(c.owed)}>{c.owed ? <b>{m(c.owed)}</b> : <span className="muted">Paid up</span>}{own.some((o) => o.currency !== cur) && <div className="xs muted">{own.map((o) => exact(o.total, o.currency)).join(' + ')}</div>}</td></tr>); })}</tbody>
        </Table>}</section>
    </>
  );
}
