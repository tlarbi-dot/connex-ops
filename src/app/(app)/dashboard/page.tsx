import Link from 'next/link';
import { requireMe } from '@/lib/auth';
import { db } from '@/lib/supabase/server';
import { every, cashStatus, invoiceStatus, loadFacts, loadSettings, loadSteps, ok, staffMap } from '@/lib/data';
import { isManager, canPay, canSeeBooks, canSeePrices, canWork } from '@/lib/roles';
import { WORKING, isWorking } from '@/lib/facts';
import { arrivingSoon, toInvoice } from '@/lib/filters';
import { byMonth, converter, lastMonths, onTimeClearance, sum } from '@/lib/metrics';
import { alerts, freeDaysLeft, targets } from '@/lib/sla';
import { fmtDate, fmtDateTime, money, relTime, count } from '@/lib/format';
import { AutoRefresh } from '@/components/AutoRefresh';
import { Flags } from '@/components/Flags';
import { Glyph } from '@/components/Glyph';
import { Icon } from '@/components/Icon';
import { Avatar, Empty, Fig, PageHead, Pill, StageMini } from '@/components/ui';
import { Table } from '@/components/Table';

export const metadata = { title: 'Command Center' };

export default async function Dashboard() {
  const me = await requireMe();
  const sb = db();
  const manager = isManager(me.profile.role), money_ = canPay(me.profile.role);
  const [settings, all, names, steps, cash, inv, exc, ms, done, notes, docs, audit] = ok(await Promise.all([
    loadSettings(), loadFacts(), staffMap(), loadSteps(),
    every((a, b) => sb.from('cash_advances').select('id, amount, retire_due, status').eq('archived', false).in('status', ['Issued', 'Overdue']).order('id').range(a, b)),
    every((a, b) => sb.from('invoices').select('id, amount, amount_paid, currency, fx_rate, due_date, status').eq('archived', false).in('status', ['Issued', 'Part-paid', 'Overdue']).order('id').range(a, b)),
    sb.from('exceptions').select('id, type, escalation_level, description, shipment_id, due').eq('archived', false).is('resolved_at', null).order('escalation_level', { ascending: false }).limit(6),
    sb.from('milestones').select('id, shipment_id, status_to, note, changed_at, changed_by').order('changed_at', { ascending: false }).limit(12),
    sb.from('shipment_steps').select('id, shipment_id, step, completed_at, completed_by').not('completed_at', 'is', null).order('completed_at', { ascending: false }).limit(12),
    sb.from('comments').select('id, shipment_id, body, created_at, created_by').eq('archived', false).order('created_at', { ascending: false }).limit(12),
    sb.from('documents').select('id, shipment_id, doc_type, received_at, uploaded_by').eq('archived', false).not('file_path', 'is', null).order('received_at', { ascending: false }).limit(12),
    manager ? sb.from('audit_log').select('*').order('at', { ascending: false }).limit(12) : Promise.resolve({ data: [] as never[] }),
  ]));
  const cfg = targets(settings), ghs = converter(settings, 'GHS');
  const rows = all.filter(isWorking);
  const ref = new Map(all.map((r) => [r.id, r]));
  const problems = alerts(rows, cfg);
  const late = problems.filter((p) => p.top.severity === 'bad');
  const arriving = rows.filter((s) => arrivingSoon(s, cfg)).sort((a, b) => a.eta!.localeCompare(b.eta!));
  const demurrage = rows.filter((s) => (freeDaysLeft(s, cfg) ?? 99) < 0);
  const overdueCash = cash.filter((c) => cashStatus(c) === 'Overdue');
  const overdueInv = inv.filter((i) => invoiceStatus(i) === 'Overdue');
  const owed = (list: { amount: number; amount_paid: number; currency: string; fx_rate: number }[]) => sum(list, (i) => ghs(i.amount - i.amount_paid, i.currency, i.fx_rate));
  const toApprove = sum(rows, (r) => r.payments_to_approve);
  const escalated = (exc.data ?? []).filter((e) => e.escalation_level >= 3).length;
  const stages = WORKING.map((s) => ({ s, n: rows.filter((r) => r.status === s).length }));
  const maxStage = Math.max(1, ...stages.map((x) => x.n));
  const load = new Map<string, { id: string; n: number; bad: number }>();
  const lateIds = new Set(late.map((p) => p.s.id));
  rows.forEach((r) => { const k = r.assigned_officer_name ?? 'No officer'; const o = load.get(k) ?? { id: r.assigned_officer_id ?? 'none', n: 0, bad: 0 }; o.n++; if (lateIds.has(r.id)) o.bad++; load.set(k, o); });
  const maxLoad = Math.max(1, ...[...load.values()].map((x) => x.n));
  const months = byMonth(all, lastMonths(6), ghs);
  const maxTeu = Math.max(1, ...months.map((m) => m.teu));
  const month = new Date().toISOString().slice(0, 7);
  const clearedNow = all.filter((s) => s.cleared_on?.startsWith(month));
  const onTime = onTimeClearance(clearedNow, cfg);
  const hour = new Date().getUTCHours();
  const label = new Map(steps.map((s) => [s.key, s.label]));

  const kpis = [
    { art: 'files' as const, v: rows.length, n: `Open files, ${Math.round(sum(rows, (r) => r.teu))} TEU`, href: '/shipments' },
    { art: 'clock' as const, v: late.length, n: 'Files late', href: '/shipments?view=late&sla=bad', bad: true },
    { art: 'vessel' as const, v: arriving.length, n: `Arriving in ${cfg.arrivalWindowDays} days`, href: '/shipments?view=arriving' },
    { art: 'ship' as const, v: sum(rows, (r) => r.containers_in_port), n: 'Containers in port', href: '/shipments?view=port' },
    { art: 'alert' as const, v: demurrage.length, n: 'On demurrage', href: '/shipments?view=late&sla=bad', bad: true },
    { art: 'pay' as const, v: toApprove, n: 'Payments to approve', href: '/payments', bad: true },
    { art: 'coins' as const, v: overdueCash.length, n: 'Cash not retired', href: '/cash', bad: true },
    { art: 'invoice' as const, v: rows.filter(toInvoice).length, n: 'To invoice', href: '/shipments?view=invoice' },
    { art: 'hourglass' as const, v: rows.filter((r) => r.waiting_on).length, n: 'Waiting on someone', href: '/shipments?view=blocked' },
    { art: 'shield' as const, v: clearedNow.length, n: `Cleared this month${onTime.pct === null ? '' : ` · ${onTime.pct.toFixed(0)}% on time`}`, href: '/performance' },
  ].filter((k) => k.art !== 'pay' || canSeePrices(me.profile.role));

  const feed = [
    ...(ms.data ?? []).map((m) => ({ k: `m${m.id}`, at: m.changed_at, by: m.changed_by, file: m.shipment_id, what: `moved to ${m.status_to}`, more: m.note, c: '' })),
    ...(done.data ?? []).map((m) => ({ k: `s${m.id}`, at: m.completed_at!, by: m.completed_by, file: m.shipment_id, what: `finished “${label.get(m.step) ?? m.step}”`, more: null, c: 'ok' })),
    ...(notes.data ?? []).map((m) => ({ k: `c${m.id}`, at: m.created_at, by: m.created_by, file: m.shipment_id, what: 'wrote', more: m.body, c: 'two' })),
    ...(docs.data ?? []).map((m) => ({ k: `d${m.id}`, at: m.received_at ?? '', by: m.uploaded_by, file: m.shipment_id, what: `added ${m.doc_type}`, more: null, c: 'two' })),
  ].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 12);

  return (
    <>
      <AutoRefresh />
      <PageHead art="dash" title="Command Center" crumb={<>{hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'}, {me.profile.full_name.split(' ')[0]}</>}
        sub={(late.length > 0 || overdueInv.length > 0 || overdueCash.length > 0 || escalated > 0) && (
          <div className="alerts"><Icon name="alert" size={18} />
            <Link href="/shipments?view=late&sla=bad"><b>{late.length} file{late.length === 1 ? ' needs' : 's need'} action today</b></Link>
            {overdueInv.length > 0 && <Link href="/payments#invoices">{overdueInv.length} customer invoice{overdueInv.length > 1 ? 's' : ''} overdue</Link>}
            {overdueCash.length > 0 && <Link href="/cash">{overdueCash.length} cash advance{overdueCash.length > 1 ? 's' : ''} not retired in time</Link>}
            {escalated > 0 && <Link href="/exceptions">{escalated} exception{escalated > 1 ? 's' : ''} with the managers</Link>}
          </div>)}
        actions={canWork(me.profile.role, 'drop') && <>
          {canWork(me.profile.role, 'open_file') && <Link href="/shipments/new" className="btn"><Icon name="plus" size={18} /> Open new file</Link>}
          <Link href="/intake" className="btn acc"><Icon name="upload" size={18} /> Drop a folder</Link>
        </>}>
        <div className="figs">{kpis.map((k) => <Fig key={k.n} v={k.v.toLocaleString('en-GB')} n={k.n} art={k.art} href={k.href} bad={k.bad && k.v > 0} />)}</div>
      </PageHead>

      <section className="card">
        <div className="sec-head"><h2 className="titled"><Glyph name="alert" size={30} />Needs attention</h2><span className="row"><Link href="/shipments?view=late" className="small">All {problems.length} late or at risk</Link><a href="/shipments/export?view=late" className="btn sm excel" aria-label="Download as Excel: late or at risk"><Icon name="download" size={16} />Excel</a></span></div>
        {problems.length === 0 ? (rows.length ? <Empty icon="done">Nothing is late or at risk.</Empty> : <Empty icon="ship" action={<Link href="/intake" className="btn acc">Drop a folder</Link>}>No open files yet. Drop a folder of shipment papers and the system opens the files, or open one by hand.</Empty>) : (
          <Table excel={false}>
            <thead><tr><th>File</th><th>Customer</th><th>Stage</th><th>Why</th><th>Next action</th><th>Officer</th></tr></thead>
            <tbody>{problems.slice(0, 12).map(({ s: o, flags, top }) => (
              <tr key={o.id} className="hover">
                <td><Link href={`/shipments/${o.id}`} className="mono go">{o.file_ref}</Link><div className="xs muted sel">{o.bl_or_awb_no ?? o.service_type}</div></td>
                <td>{o.customer_name}</td>
                <td><StageMini status={o.status} /><div>{o.status}</div></td>
                <td className="wrap"><Flags flags={flags} /><div className="xs muted">{top.problem}</div></td>
                <td className="wrap">{o.next_action ?? <span className="muted">—</span>}{o.next_action_due && <div className={`xs ${Date.parse(o.next_action_due) < Date.now() ? 'late' : 'muted'}`}>{relTime(o.next_action_due)} · {o.next_action_owner_name ?? 'no owner'}</div>}</td>
                <td>{o.assigned_officer_name ? <Avatar name={o.assigned_officer_name} /> : '—'}</td>
              </tr>))}</tbody>
          </Table>
        )}
      </section>

      <div className="grid-2">
        <section className="card pad stack">
          <div className="row between"><h2 className="titled"><Glyph name="board" size={30} />Open files by stage</h2><Link href="/board" className="small">Status board</Link></div>
          {stages.map(({ s, n }) => (
            <Link key={s} href={`/shipments?status=${encodeURIComponent(s)}`} className="hbar">
              <span>{s}</span>
              <span className="bar"><span style={{ width: `${(n / maxStage) * 100}%` }} /></span>
              <span>{n}</span>
            </Link>
          ))}
        </section>
        <section className="card pad stack">
          <div className="row between"><h2 className="titled"><Glyph name="perf" size={30} />TEUs by month</h2><Link href="/performance" className="small">Performance</Link></div>
          <div className="cols">{months.map((m) => <div key={m.key} title={count(m.files, 'file')}><span>{Math.round(m.teu)}</span><i style={{ height: `${(m.teu / maxTeu) * 172}px` }} /></div>)}</div>
          <div className="col-labels">{months.map((m) => <span key={m.key}>{m.label}<br />{count(m.files, 'file')}</span>)}</div>
        </section>
      </div>

      <div className="grid-2">
        <section className="card">
          <div className="sec-head"><h2 className="titled"><Glyph name="vessel" size={30} />Arriving soon</h2><span className="row"><Link href="/shipments?view=arriving" className="small">All {arriving.length}</Link><a href="/shipments/export?view=arriving" className="btn sm excel" aria-label="Download as Excel: arriving soon"><Icon name="download" size={16} />Excel</a></span></div>
          {arriving.length === 0 ? <Empty icon="vessel">No arrivals expected in the next {cfg.arrivalWindowDays} days.</Empty> : (
            <Table excel={false}><thead><tr><th>ETA</th><th>File</th><th>Vessel</th><th>BOE</th></tr></thead>
              <tbody>{arriving.slice(0, 8).map((s) => <tr key={s.id} className="hover"><td>{fmtDate(s.eta)}<div className="xs muted">{relTime(s.eta)}</div></td><td><Link className="mono go" href={`/shipments/${s.id}`}>{s.file_ref}</Link><div className="xs muted">{s.customer_name}</div></td><td className="small">{s.vessel_or_flight ?? '—'}</td><td>{s.boe_submitted_on ? <Pill cls="ok">Submitted</Pill> : <Pill cls="warn">Not ready</Pill>}</td></tr>)}</tbody></Table>)}
        </section>
        <section className="card pad stack">
          <div className="row between"><h2 className="titled"><Glyph name="users" size={30} />Workload by officer</h2><Link href="/shipments?view=unassigned" className="small">Files with no officer or desk lead</Link></div>
          {[...load.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 12).map(([name, o]) => (
            <Link key={name} href={`/shipments?officer=${o.id}`} className="hbar">
              <span>{name === 'No officer' ? <span className="late">No officer</span> : name}{o.bad > 0 && <span className="xs late"> · {o.bad} late</span>}</span>
              <span className="bar"><span className={name === 'No officer' ? 'bad' : undefined} style={{ width: `${(o.n / maxLoad) * 100}%` }} /></span>
              <span>{o.n}</span>
            </Link>
          ))}
        </section>
      </div>

      <div className="grid-2">
        <section className="card">
          <div className="sec-head"><h2 className="titled"><Glyph name="clock" size={30} />Live activity</h2><span className="small muted">Updates every minute</span></div>
          {feed.length === 0 ? <Empty>Nothing recorded yet.</Empty> : <ul className="tl">{feed.map((a) => { const s = ref.get(a.file ?? ''); return (
            <li key={a.k}><span className="rail"><i className={a.c} /><b /></span>
              <div className="body"><span><b>{a.by ? names.get(a.by) ?? 'Someone' : 'System'}</b> {a.what}{s && <> · <Link href={`/shipments/${s.id}`} className="mono">{s.file_ref}</Link></>}</span>
                {a.more && <span className="small">{a.more.length > 140 ? `${a.more.slice(0, 140)}…` : a.more}</span>}<span className="xs muted">{relTime(a.at)}{s ? ` · ${s.customer_name}` : ''}</span></div></li>); })}</ul>}
        </section>
        <div className="stack lg">
          <section className="card">
            <div className="sec-head"><h2 className="titled"><Glyph name="note" size={30} />Open exceptions</h2><Link href="/exceptions" className="small">All exceptions</Link></div>
            {(exc.data ?? []).length === 0 ? <Empty icon="alert">No open exceptions.</Empty> : (
              <ul className="tl">{(exc.data ?? []).map((e) => (
                <li key={e.id}><span className="rail"><i className={e.escalation_level >= 3 ? 'bad' : 'warn'} /><b /></span>
                  <div className="body"><span><Pill v={e.escalation_level >= 3 ? 'Red' : 'Amber'}>Level {e.escalation_level}</Pill> <b>{e.type}</b>{e.shipment_id && <> · <Link href={`/shipments/${e.shipment_id}`} className="mono">{ref.get(e.shipment_id)?.file_ref ?? 'file'}</Link></>}</span>
                    <span className="small">{e.description}</span>{e.due && <span className="xs muted">Due {fmtDateTime(e.due)}</span>}</div></li>))}</ul>
            )}
          </section>
          {money_ && (
            <section className="card pad stack">
              <div className="row between"><h2 className="titled"><Glyph name="fin" size={30} />Money</h2>{canSeeBooks(me.profile.role) && <Link href="/finance" className="small">Finance</Link>}</div>
              <dl className="kv money">
                <dt>Expected margin, open files</dt><dd>{money(sum(rows, (r) => ghs(r.margin, r.currency, r.fx_rate)))}</dd>
                <dt>Work done, not invoiced</dt><dd>{money(sum(rows.filter(toInvoice), (r) => ghs(r.revenue, r.currency, r.fx_rate)))}</dd>
                <dt>Customers owe us</dt><dd>{money(owed(inv))}</dd>
                <dt>Overdue invoices</dt><dd className={`${overdueInv.length ? 'late' : ''}`}>{overdueInv.length} · {money(owed(overdueInv))}</dd>
                <dt>Cash with officers</dt><dd>{money(sum(cash, (c) => c.amount))}</dd>
              </dl>
              <p className="xs muted">In GHS. Other currencies are converted at the exchange rate of each record.</p>
            </section>
          )}
        </div>
      </div>

      {manager && (
        <section className="card">
          <div className="sec-head"><h2 className="titled"><Glyph name="report" size={30} />Latest changes</h2><span className="small muted">From the audit log, managers only</span></div>
          <ul className="tl">{(audit.data ?? []).map((a) => {
            const changed = Object.keys((a.new_values as Record<string, unknown>) ?? {}).filter((k) => !['id', 'created_at', 'created_by', 'updated_at', 'updated_by'].includes(k));
            return (
              <li key={a.id}><span className="rail"><i className={a.action === 'insert' ? 'two' : ''} /><b /></span>
                <div className="body"><span><b>{a.user_id ? names.get(a.user_id) ?? 'Someone' : 'System'}</b> {a.action === 'insert' ? 'added' : a.action === 'archive' ? 'archived' : 'changed'} {a.table_name.replace(/_/g, ' ').replace(/s$/, '')}{a.action === 'update' && <span className="muted"> · {changed.slice(0, 4).join(', ').replace(/_/g, ' ')}</span>}</span>
                  <span className="xs muted">{fmtDateTime(a.at)}</span></div></li>);
          })}</ul>
        </section>
      )}
      <p className="xs muted">Times are Ghana time (GMT). Today is {fmtDate(new Date().toISOString().slice(0, 10))}.</p>
    </>
  );
}
