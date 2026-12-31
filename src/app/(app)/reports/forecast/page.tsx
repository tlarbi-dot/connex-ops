import Link from 'next/link';
import { requireMe } from '@/lib/auth';
import { db } from '@/lib/supabase/server';
import { every, loadFacts, loadSettings, loadStaff } from '@/lib/data';
import { completedOn, ratesOf } from '@/lib/metrics';
import { costLine } from '@/lib/ledger';
import { addDays, assumptions, between, BOOKED_ONLY, boxesOf, clientOf, forecast, monday, periods, total, type Booked, type Item } from '@/lib/forecast';
import { canSeeForecast, canSeePrices, canSetLimits, forecastPeople, isManager } from '@/lib/roles';
import { updateForecastAccess } from '@/app/actions';
import { monthName, shiftMonth, shortMoney } from '@/lib/monthly';
import { count, fmtDate, money } from '@/lib/format';
import { x } from '@/lib/cells';
import { Choose } from '@/components/Choose';
import { Icon } from '@/components/Icon';
import { PrintButton } from '@/components/PrintButton';
import { Empty, Fig, PageHead, Pill, one, type SP } from '@/components/ui';
import { Table } from '@/components/Table';
import { Popover } from '@/components/Popover';
import { SubmitButton } from '@/components/SubmitButton';

export const metadata = { title: 'Cash flow forecast' };

const PAGE = '/reports/forecast', m = (v: number) => (v ? money(v) : '—');

/** The money needed per week or month to get the open files done, from the assumptions and from what is booked on the files. */
export default async function ForecastPage(props: { searchParams: Promise<SP> }) {
  const sp = await props.searchParams, me = await requireMe(), settings = await loadSettings();
  if (!canSeeForecast(me.profile, settings)) return <><PageHead art="chart" title="Cash flow forecast" /><section className="card"><Empty icon="lock">This page is only for the Managing Director and the people they choose. Ask them if you need it.</Empty></section></>;
  const [facts, extra, costs, pays, boxes, staff] = await Promise.all([loadFacts(),
    every((a, b) => db().from('shipments').select('id, cif_value').eq('archived', false).not('cif_value', 'is', null).order('id').range(a, b)),
    every((a, b) => db().from('cost_lines').select('*').eq('archived', false).order('id').range(a, b)),
    every((a, b) => db().from('payment_requests').select('id, cost_line_id, amount, currency, fx_rate, status, deadline').eq('archived', false).order('id').range(a, b)),
    every((a, b) => db().from('containers').select('id, shipment_id, size_type').eq('archived', false).order('id').range(a, b)), loadStaff()]);
  const a = assumptions(settings), rates = ratesOf(settings), today = new Date().toISOString().slice(0, 10);
  const cif = new Map(extra.map((s) => [s.id, s.cif_value])), sizes = new Map<string, (string | null)[]>(), booked = new Map<string, Booked[]>();
  for (const c of boxes) sizes.set(c.shipment_id, [...(sizes.get(c.shipment_id) ?? []), c.size_type]);
  for (const l of costs) {
    const c = costLine(l, pays), until = pays.filter((p) => c.waiting.some((w) => w.id === p.id) && p.deadline).map((p) => p.deadline!).sort()[0] ?? null;
    booked.set(l.shipment_id, [...(booked.get(l.shipment_id) ?? []), { category: l.category, text: `${l.description ?? ''} ${l.supplier ?? ''}`, left: c.left * l.fx_rate, deadline: until, state: c.state }]);
  }
  const names = [...new Map(facts.filter((s) => s.status !== 'Closed').map((s) => [s.customer_id, s.customer_name]))].map(([value, label]) => ({ value, label })).sort((p, q) => p.label.localeCompare(q.label));
  const customer = names.find((c) => c.value === one(sp.customer));
  const files = facts.filter((s) => !customer || s.customer_id === customer.value).map((s) => ({ ...s, cleared: !!completedOn(s), cif_value: cif.get(s.id) ?? null, sizes: sizes.get(s.id) ?? [], costs: booked.get(s.id) ?? [] }));
  const { items, gaps } = forecast(files, a, (c) => rates[c] || 1);

  const by = one(sp.by) === 'month' ? 'month' : 'week', cols = periods(by, today, items, a.history), now = cols.find((c) => c.now)!;
  const late = items.filter((i) => i.on && i.on < now.from), undated = items.filter((i) => !i.on), ahead = cols.filter((c) => !c.past), older = items.filter((i) => i.on && i.on < cols[0]!.from);
  const name = (c: { from: string; to: string }) => (by === 'week' ? `${fmtDate(c.from).slice(0, 5)}–${fmtDate(c.to).slice(0, 5)}` : monthName(c.from));
  const label = (c: { from: string }) => (by === 'week' ? fmtDate(c.from).slice(0, 5) : monthName(c.from).slice(0, 3));
  const to = (o: Record<string, string | undefined>) => { const q = new URLSearchParams(Object.entries({ by, customer: customer?.value, ...o }).filter((e): e is [string, string] => !!e[1])); return `${PAGE}?${q}`; };
  const pick = one(sp.p), chosen = pick === 'late' ? { key: 'late', title: `Late: planned before ${fmtDate(now.from)}`, list: late } : pick === 'none' ? { key: 'none', title: 'No usable date', list: undated }
    : (() => { const c = cols.find((k) => k.key === pick) ?? now; return { key: c.key, title: `${c.now ? (by === 'week' ? 'This week, ' : 'This month, ') : ''}${name(c)}`, list: between(items, c.from, c.to) }; })();

  const mon = monday(today), month = today.slice(0, 7), last = (k: string) => addDays(`${shiftMonth(k, 1)}-01`, -1);
  const span = (from: string, until: string) => total(between(items, from, until));
  const rowsOf = (list: Item[]) => { const g = new Map<string, Item[]>(); for (const i of list) g.set(i.file.id, [...(g.get(i.file.id) ?? []), i]); return [...g.values()].map((l) => ({ s: l[0]!.file, l, sum: total(l), on: l.map((i) => i.on ?? '9').sort()[0]! })).sort((p, q) => p.on.localeCompare(q.on) || q.sum - p.sum); };
  const rows = rowsOf(chosen.list), order = [...a.charges.map((c) => c.name), BOOKED_ONLY], used = order.filter((c) => items.some((i) => i.charge === c));
  const perCustomer = [...new Set(chosen.list.map((i) => i.file.customer_name))].map((n) => { const l = chosen.list.filter((i) => i.file.customer_name === n); return { n, files: new Set(l.map((i) => i.file.id)).size, sum: total(l) }; }).sort((p, q) => q.sum - p.sum);
  const perPayee = [...new Set(chosen.list.map((i) => i.payee))].map((n) => ({ n, sum: total(chosen.list.filter((i) => i.payee === n)) })).sort((p, q) => q.sum - p.sum);
  const bars = [...(older.length ? [{ key: 'late', label: 'Earlier', v: total(older), cls: 'bad', tip: `Planned before ${fmtDate(cols[0]!.from)}` }] : []), ...cols.map((c) => ({ key: c.key, label: label(c), v: span(c.from, c.to), cls: c.past ? 'bad' : c.now ? 'two' : '', tip: name(c) }))], top = Math.max(1, ...bars.map((b) => b.v));
  const missing = [...new Set(gaps.map((g) => g.why))].map((why) => ({ why, list: gaps.filter((g) => g.why === why).map((g) => g.file) }));
  const unlisted = [...new Map(items.filter((i) => !i.booked && !clientOf(a, i.file.customer_id, i.file.customer_name)).map((i) => [i.file.customer_id, i.file.customer_name])).values()].sort();
  const empty = a.charges.every((c) => !c.r20 && !c.r40 && !c.flat && !c.pct), edit = isManager(me.profile.role);
  const others = staff.filter((p) => p.active && p.role !== 'Managing Director' && canSeePrices(p.role)), allowed = forecastPeople(settings), guests = others.filter((p) => allowed.includes(p.id));
  const cell = (list: Item[], key: string, strong = false) => { const v = total(list); return <td key={key} className={`r${strong ? ' strong' : ''}`} {...x(v)}>{v ? Math.round(v).toLocaleString('en-GB') : '—'}</td>; };

  return (
    <>
      <PageHead art="chart" title={customer ? customer.label : 'Cash flow forecast'} crumb={customer && <Link href={to({ customer: undefined })}>Cash flow forecast, all customers</Link>}
        sub="Money needed to get the open files done, in GHS"
        actions={<>
          <nav className="seg" aria-label="Show per">{([['week', 'Weekly'], ['month', 'Monthly']] as const).map(([k, t]) => <Link key={k} href={to({ by: k })} className={by === k ? 'on' : ''} aria-current={by === k ? 'true' : undefined}>{t}</Link>)}</nav>
          <Choose label="Customer" name="customer" value={customer?.value ?? ''} base={to({ customer: undefined })} all="All customers" options={names} />
          <Link href={`${PAGE}/assumptions`} className="btn"><Icon name="settings" size={18} />Assumptions</Link>
          {canSetLimits(me.profile.role) && <Popover label={guests.length ? `You and ${count(guests.length, 'other person', 'other people')}` : 'Only you'} title="Who can open this page">
            <form action={updateForecastAccess} className="stack"><p className="small">You always can. Tick a person to let them in; take the tick away to stop it.</p>
              {others.length ? <div className="stack xs-gap">{others.map((p) => <label key={p.id} className="row"><input type="checkbox" name="people" value={p.id} defaultChecked={guests.includes(p)} />{p.full_name} <span className="xs muted">{p.role}</span></label>)}</div> : <p className="small muted">There is nobody else to choose yet.</p>}
              <div><SubmitButton className="btn sm pri">Save</SubmitButton></div></form></Popover>}
          <PrintButton /></>}>
        <div className="figs amounts">
          <Fig v={m(span(mon, addDays(mon, 6)))} n={<><b>This week</b><br />{weekSpan(mon)}</>} href={to({ by: 'week', p: mon })} />
          <Fig v={m(span(addDays(mon, 7), addDays(mon, 13)))} n={<><b>Next week</b><br />{weekSpan(addDays(mon, 7))}</>} href={to({ by: 'week', p: addDays(mon, 7) })} />
          <Fig v={m(span(`${month}-01`, last(month)))} n={<><b>This month</b><br />{monthName(month)}, late ones included</>} href={to({ by: 'month', p: `${month}-01` })} />
          <Fig v={m(span(`${shiftMonth(month, 1)}-01`, last(shiftMonth(month, 1))))} n={<><b>Next month</b><br />{monthName(shiftMonth(month, 1))}</>} href={to({ by: 'month', p: `${shiftMonth(month, 1)}-01` })} />
          <Fig v={m(total(items.filter((i) => i.on && i.on < mon)))} bad={items.some((i) => i.on && i.on < mon)} n={<><b>Late</b><br />Planned before this week, not marked as paid</>} href={to({ by: 'week', p: 'late' })} />
        </div>
      </PageHead>

      {empty && <div className="callout orange"><Icon name="alert" /><span><strong>There are no rates yet.</strong> Only costs booked on files are shown. <Link href={`${PAGE}/assumptions`}>Fill in the assumptions</Link>.</span></div>}
      {late.length > 0 && <div className="callout orange"><Icon name="alert" /><span><strong>Is the late amount really unpaid?</strong> A payment stays here until it is booked and paid on the file, or its “Shipping line paid” or “Terminal paid” date is filled in.</span></div>}

      <section className="card pad stack">
        <div className="row between"><h2>Money needed per {by}</h2><span className="row"><span className="small muted">Red: late. Click a {by} to see its files.</span></span></div>
        <div className="months-wrap"><div>
          <div className="cols tall">{bars.map((b) => <div key={b.key + b.label}><span>{b.v ? shortMoney(b.v, 'GHS') : '—'}</span><i className={b.cls} title={`${b.tip}: ${m(b.v)}`} style={{ height: `${(b.v / top) * 88}%` }} /></div>)}</div>
          <div className="col-labels">{bars.map((b) => <span key={b.key + b.label}><Link href={to({ p: b.key })} className={b.key === chosen.key ? 'strong' : ''} aria-label={`Show ${b.tip}`}>{b.label}</Link></span>)}</div></div></div>
        <p className="small muted">Only files that are already open. Later {by}s fill up as new shipments are opened.</p>
      </section>

      <section className="card"><div className="sec-head"><h2>What the money is for</h2><span className="small muted">GHS</span></div>
        {items.length ? <Table excel={`Cash flow forecast per ${by}`} keep><thead><tr><th>Charge</th><th className="r">Late</th>{ahead.map((c) => <th key={c.key} className="r">{by === 'week' ? <>{name(c).split('–')[0]}–<wbr />{name(c).split('–')[1]}</> : monthName(c.from)}</th>)}<th className="r">No date</th><th className="r">Total</th></tr></thead><tbody>
          {used.map((c) => { const l = items.filter((i) => i.charge === c); return <tr key={c}><td>{c}</td>{cell(l.filter((i) => late.includes(i)), 'late')}{ahead.map((k) => cell(between(l, k.from, k.to), k.key))}{cell(l.filter((i) => !i.on), 'none')}{cell(l, 'all', true)}</tr>; })}
          <tr className="strong"><td>Total</td>{cell(late, 'late')}{ahead.map((k) => cell(between(items, k.from, k.to), k.key))}{cell(undated, 'none')}{cell(items, 'all')}</tr>
        </tbody></Table> : <Empty icon="cash">Nothing to pay in the forecast.</Empty>}</section>

      <section className="card" id="files"><div className="sec-head"><h2>{chosen.title}</h2><span className="row"><b>{money(total(chosen.list))}</b><span className="small muted">{count(rows.length, 'file')}</span></span></div>
        <div className="pad-x"><nav className="seg" aria-label="Files of"><Link href={to({ p: 'late' })} className={chosen.key === 'late' ? 'on' : ''}>Late</Link>{ahead.slice(0, 6).map((c) => <Link key={c.key} href={to({ p: c.key })} className={chosen.key === c.key ? 'on' : ''}>{c.now ? `This ${by}` : label(c)}</Link>)}<Link href={to({ p: 'none' })} className={chosen.key === 'none' ? 'on' : ''}>No date</Link></nav></div>
        {rows.length ? <Table excel={`Forecast files ${chosen.key === 'late' ? 'late' : chosen.key === 'none' ? 'without date' : name(cols.find((c) => c.key === chosen.key)!)}`}>
          <thead><tr><th>File</th><th>Customer</th><th>ETA</th><th>Pay by</th><th>Containers</th><th>What to pay</th><th className="r">Total</th></tr></thead>
          <tbody>{rows.map(({ s, l, sum, on }) => { const n = boxesOf(s.container_spec, s.teu, s.sizes); return <tr key={s.id} className="hover"><td><Link href={`/shipments/${s.id}?tab=money`} className="go mono">{s.file_ref}</Link><div className="xs muted">{s.service_type} · {s.status}</div></td>
            <td>{s.customer_name}</td><td {...x(s.eta)}>{s.eta ? fmtDate(s.eta) : '—'}</td><td {...x(on === '9' ? null : on)}>{on === '9' ? '—' : fmtDate(on)}</td><td>{n ? [n.n20 && `${n.n20} × 20ft`, n.n40 && `${n.n40} × 40ft`].filter(Boolean).join(', ') : '—'}</td>
            <td className="wrap small" {...x(l.map((i) => i.charge).join(', '), Object.fromEntries(used.map((c) => [c, total(l.filter((i) => i.charge === c)) || null])))}>{l.map((i, k) => <div key={k}>{i.charge} {money(i.amount)}{i.booked && <> <Pill cls="info">Booked</Pill></>}</div>)}</td><td className="r strong" {...x(sum)}>{money(sum)}</td></tr>; })}</tbody>
        </Table> : <Empty icon="cash">Nothing to pay here.</Empty>}</section>

      {rows.length > 0 && <section className="grid-2">
        <div className="card"><div className="sec-head"><h2>Who to pay</h2><span className="small muted">{chosen.title}</span></div><Table excel={false} keep><thead><tr><th>Payee</th><th className="r">Amount</th></tr></thead><tbody>{perPayee.map((p) => <tr key={p.n}><td>{p.n}</td><td className="r">{money(p.sum)}</td></tr>)}</tbody></Table></div>
        <div className="card"><div className="sec-head"><h2>For which customer</h2><span className="small muted">{chosen.title}</span></div><Table excel={false} keep><thead><tr><th>Customer</th><th className="r">Files</th><th className="r">Amount</th></tr></thead><tbody>{perCustomer.map((p) => <tr key={p.n}><td>{p.n}</td><td className="r">{p.files}</td><td className="r">{money(p.sum)}</td></tr>)}</tbody></Table></div>
      </section>}

      {(missing.length > 0 || unlisted.length > 0) && <section className="card pad stack"><h2>What the forecast is missing</h2>
        {missing.map((g) => <div key={g.why}><b>{g.why}: {count(g.list.length, 'file')}</b> <span className="small muted">{g.why === 'CIF value missing' ? 'The FDA fee is left out. Fill it in on File details.' : g.why.startsWith('Container') ? 'Charges per container are left out. Fill in “2 x 40” on File details, or add the containers.' : 'Counted under “No date”. Correct the ETA on File details.'}</span>
          <details><summary className="small">Show the files</summary><p className="small">{g.list.map((s, i) => <span key={s.id}>{i > 0 && ', '}<Link className="mono" href={`/shipments/${s.id}?tab=details`}>{s.file_ref}</Link></span>)}</p></details></div>)}
        {unlisted.length > 0 && <div><b>Customers not in your assumptions: {unlisted.length}</b> <span className="small muted">They get the usual charges. {edit && <Link href={`${PAGE}/assumptions#customers`}>Set them up</Link>}</span><p className="small">{unlisted.join(', ')}</p></div>}
      </section>}
    </>
  );
}
const weekSpan = (from: string) => `${fmtDate(from).slice(0, 5)}–${fmtDate(addDays(from, 6)).slice(0, 5)}`;
