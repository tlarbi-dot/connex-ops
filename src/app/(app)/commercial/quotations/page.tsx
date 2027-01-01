import Link from 'next/link';
import { converter, sum } from '@/lib/metrics';
import { staffMap } from '@/lib/data';
import { count, exact, fmtDate, money } from '@/lib/format';
import { commercial, loadQuotations } from '@/lib/quotation/data';
import { linesOf, marginOf, pct, winRate, type Quotation } from '@/lib/quotation/parts';
import { x } from '@/lib/cells';
import { Empty, Fig, PageHead, one, type SP } from '@/components/ui';
import { Table } from '@/components/Table';
import { Locked, NewButton, PdfButtons, QuoteStatus, Team } from '../parts';

export const metadata = { title: 'Quotations' };
const round = (v: number) => Math.round(v * 100) / 100;

const job = (q: Quotation) => [q.service, [q.route_from, q.route_to].filter(Boolean).join(' → '), q.volume].filter(Boolean).join(' · ');

/** Every quotation with its price, our cost and what we make on it. */
export default async function Quotations(props: { searchParams: Promise<SP> }) {
  const sp = await props.searchParams, { settings, may } = await commercial();
  if (!may) return <Locked title="Quotations" />;
  const [all, names] = await Promise.all([loadQuotations(), staffMap()]);
  const cur = one(sp.cur) === 'USD' ? 'USD' : 'GHS', conv = converter(settings, cur), today = new Date().toISOString().slice(0, 10), m = (v: number) => money(v, cur);
  const find = (one(sp.q) ?? '').trim().toLowerCase(), list = find ? all.filter((q) => [q.quote_no, q.client, q.service, q.cargo, q.route_from, q.route_to].some((v) => v?.toLowerCase().includes(find))) : all;
  const price = (qs: Quotation[]) => sum(qs, (q) => conv(q.price_total, q.currency, q.fx_rate)), cost = (qs: Quotation[]) => sum(qs, (q) => conv(q.cost_total, q.currency, q.fx_rate));
  const won = all.filter((q) => q.status === 'Accepted'), open = all.filter((q) => q.status === 'Sent'), priced = all.filter((q) => q.price_total > 0), win = winRate(all), nocost = (q: Quotation) => linesOf(q).filter((l) => l.cost == null).length;
  return (
    <>
      <PageHead art="invoice" title="Quotations" sub="Prices for clients, with our cost and what we make on each one. The client only gets the PDF, without cost or profit."
        actions={<><NewButton /><nav className="seg" aria-label="Currency">{['GHS', 'USD'].map((c) => <Link key={c} href={`/commercial/quotations?cur=${c}${find ? `&q=${encodeURIComponent(find)}` : ''}`} className={cur === c ? 'on' : ''} aria-current={cur === c ? 'true' : undefined}>{c}</Link>)}</nav><Team back="/commercial/quotations" /></>}>
        <div className="figs amounts">
          <Fig v={m(price(open))} n={<><b>Waiting for an answer</b><br />{count(open.length, 'quotation')}</>} href="/commercial/tracker?show=waiting" />
          <Fig v={m(price(won))} n={<><b>Accepted</b><br />{count(won.length, 'quotation')}</>} href="/commercial/tracker?show=accepted" />
          <Fig v={m(price(won) - cost(won))} n={<><b>Profit on accepted</b><br />Margin {pct(marginOf(price(won), cost(won)))}</>} />
          <Fig v={pct(marginOf(price(priced), cost(priced)))} n={<><b>Average margin</b><br />On all quotations</>} />
          <Fig v={win.pct == null ? '—' : `${Math.round(win.pct)}%`} n={<><b>Win rate</b><br />{win.all ? `${win.won} of ${win.all} answered` : 'No answers yet'}</>} />
        </div>
      </PageHead>
      <section className="card"><div className="sec-head"><h2>All quotations</h2>
        <form action="/commercial/quotations" className="row nowrap"><input type="hidden" name="cur" value={cur} /><input className="input" type="search" name="q" defaultValue={one(sp.q) ?? ''} placeholder="Number, client, cargo or place" aria-label="Search quotations" /><button className="btn" type="submit">Search</button></form></div>
        {!list.length ? <Empty icon="report" action={find ? undefined : <NewButton />}>{find ? 'No quotation matches your search.' : 'No quotations yet. Make the first one.'}</Empty> : <Table excel="Quotations">
          <thead><tr><th>Quotation</th><th>Client · job</th><th>Status</th><th className="r">Client pays</th><th className="r">Our cost</th><th className="r">We make</th><th /></tr></thead>
          <tbody>{list.map((q) => { const profit = round(q.price_total - q.cost_total), mg = marginOf(q.price_total, q.cost_total), none = nocost(q); return (
            <tr key={q.id} className="hover">
              <td {...x(q.quote_no, { Revision: q.revision, Requested: q.requested_on })}><Link className="go mono" href={`/commercial/quotations/${q.id}`}>{q.quote_no}</Link><div className="xs muted">{fmtDate(q.requested_on)}{q.revision > 1 && ` · rev ${q.revision}`}</div></td>
              <td className="wrap" {...x(q.client, { Job: job(q), Officer: q.officer_id ? names.get(q.officer_id) : null })}>{q.client}{job(q) && <div className="small">{job(q)}</div>}{q.officer_id && <div className="xs muted">{names.get(q.officer_id)}</div>}</td>
              <td><QuoteStatus q={q} today={today} /></td>
              <td className="r" {...x(q.price_total, { Currency: q.currency })}>{q.price_total ? exact(q.price_total, q.currency) : '—'}</td><td className="r" {...x(q.cost_total)}>{q.cost_total ? exact(q.cost_total, q.currency) : '—'}</td>
              <td className="r" {...x(profit, { 'Margin %': mg == null ? null : Math.round(mg * 10) / 10 })}>{q.price_total ? <><b className={profit < 0 ? 'late' : ''}>{exact(profit, q.currency)}</b><div className="xs muted">{pct(mg)}</div></> : '—'}{none > 0 && q.price_total > 0 && <div className="xs late">{count(none, 'line')} without a cost</div>}</td>
              <td><PdfButtons q={q} small /></td></tr>); })}</tbody>
        </Table>}</section>
    </>
  );
}
