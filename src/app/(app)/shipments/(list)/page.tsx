import Link from 'next/link';
import { requireMe } from '@/lib/auth';
import { loadFacts, loadSettings, loadStaff } from '@/lib/data';
import { ENUMS, STAGES } from '@/lib/constants';
import { VIEWS, applyFilters, inView, type ListParams } from '@/lib/filters';
import { evaluate, freeDaysLeft, targets } from '@/lib/sla';
import { canLead, canSeePrices, canWork } from '@/lib/roles';
import { completedOn } from '@/lib/metrics';
import { GROUPS, groupOf, regimeOf } from '@/lib/regime';
import { monthName } from '@/lib/monthly';
import { fmtDate, money, relTime } from '@/lib/format';
import { bulkUpdate } from '@/app/actions';
import { AutoRefresh } from '@/components/AutoRefresh';
import { CheckAll } from '@/components/CheckAll';
import { Flags } from '@/components/Flags';
import { Back } from '@/components/form';
import { Icon } from '@/components/Icon';
import { Empty, PageHead, Person, Pill, StageMini, one, type SP } from '@/components/ui';
import { Tabs } from '@/components/Tabs';
import { DateBox } from '@/components/DateBox';
import { Table } from '@/components/Table';
import { SubmitButton } from '@/components/SubmitButton';

export const metadata = { title: 'Shipments' };
const SIZE = 100;
const KEYS = ['view', 'group', 'q', 'status', 'service', 'customer', 'line', 'officer', 'next', 'sla', 'month'] as const;

export default async function ShipmentsPage(props: { searchParams: Promise<SP> }) {
  const searchParams = await props.searchParams;
  const me = await requireMe();
  const p = Object.fromEntries(KEYS.map((k) => [k, (one(searchParams[k]) ?? '').trim()])) as Required<ListParams>;
  const view = p.view || 'open';
  const [all, staff, settings] = await Promise.all([loadFacts(), loadStaff(), loadSettings()]);
  const cfg = targets(settings), group = GROUPS.find((g) => g.k === p.group);
  if (!group) p.group = '';
  const mine = group ? all.filter((s) => groupOf(s) === group.k) : all;
  const rows = applyFilters(all, p, cfg, me.profile.id);
  const pages = Math.max(1, Math.ceil(rows.length / SIZE));
  const page = Math.min(pages, Math.max(1, Number(one(searchParams.page)) || 1));
  const shown = rows.slice((page - 1) * SIZE, page * SIZE);
  const write = canWork(me.profile.role, 'open_file'), prices = canSeePrices(me.profile.role);
  const customers = [...new Map(all.map((s) => [s.customer_id, s.customer_name]))].sort((a, b) => a[1].localeCompare(b[1]));
  const lines = [...new Set(all.map((s) => s.shipping_line_or_airline).filter((x): x is string => !!x))].sort();
  const months = [...new Set(all.map((s) => completedOn(s)?.slice(0, 7)).filter((x): x is string => !!x))].sort().reverse();
  if (p.month && p.month !== 'open' && !/^\d{4}-(0[1-9]|1[0-2])$/.test(p.month)) p.month = '';
  const query = (patch: Record<string, string> = {}) => {
    const sp = new URLSearchParams({ ...p, view, ...patch });
    [...sp.keys()].forEach((k) => { if (!sp.get(k)) sp.delete(k); });
    return sp.toString();
  };
  const filtered = p.q || p.status || p.service || p.officer || p.customer || p.line || p.next || p.sla || p.month;
  const here = `/shipments?${query({ page: page > 1 ? String(page) : '' })}`;
  const word: Partial<Record<keyof ListParams, string | undefined>> = {
    q: `“${p.q}”`, customer: customers.find(([id]) => id === p.customer)?.[1], officer: p.officer === 'none' ? 'No officer' : staff.find((s) => s.id === p.officer)?.full_name,
    next: p.next && `Next action: ${staff.find((s) => s.id === p.next)?.full_name}`, sla: { bad: 'Late', warn: 'At risk', ok: 'On track' }[p.sla],
    month: p.month && (p.month === 'open' ? 'Not cleared, moves on' : `Operation month: ${monthName(p.month)}`) };
  const chips = KEYS.filter((k) => k !== 'view' && k !== 'group' && p[k]).map((k) => [k, word[k] ?? p[k]] as const);
  const pick = (name: keyof ListParams, label: string, options: (string | [string, string])[]) => (
    <select name={name} defaultValue={p[name]} className="input" aria-label={label}><option value="">{label}</option>{options.map((o) => { const [v, t] = Array.isArray(o) ? o : [o, o]; return <option key={v} value={v}>{t}</option>; })}</select>
  );

  return (
    <>
      <AutoRefresh />
      <PageHead art={group?.k === 'export' ? 'vessel' : 'ship'} title={group ? `${group.label} shipments` : 'Shipments'} sub={<>{rows.length.toLocaleString('en-GB')} file{rows.length === 1 ? '' : 's'} in “{VIEWS.find((v) => v.k === view)?.label ?? 'All open'}”{group && <> · {group.about}</>}</>}
        actions={<>
          <nav className="seg" aria-label="Kind of file">{[{ k: '', label: 'All' }, ...GROUPS].map((g) => <Link key={g.k} href={`/shipments?${query({ group: g.k })}`} className={g.k === p.group ? 'on' : ''} aria-current={g.k === p.group ? 'true' : undefined}>{g.label}</Link>)}</nav>
          <a href={`/shipments/export?${query()}`} className="btn"><Icon name="download" size={18} /> Excel</a>
          <a href={`/shipments/export?${query({ format: 'csv' })}`} className="btn">CSV</a>
          {write && <Link href="/shipments/new" className="btn"><Icon name="plus" size={18} /> Open new file</Link>}
          {canWork(me.profile.role, 'drop') && <Link href="/intake" className="btn acc"><Icon name="upload" size={18} /> Drop a folder</Link>}
        </>} />
      <Tabs className="views" label="Views" open={view}>
        {VIEWS.map((v) => <Link key={v.k} href={`/shipments?${query({ view: v.k })}`} className={v.k === view ? 'on' : ''}>{v.label}<span className="n">{mine.filter((s) => inView(s, v.k, cfg, me.profile.id)).length}</span></Link>)}
      </Tabs>
      <form className="filters own" action="/shipments">
        <input type="hidden" name="view" value={view} />{group && <input type="hidden" name="group" value={group.k} />}
        <label className="search"><Icon name="search" size={18} /><span className="sr">Search</span>
          <input name="q" defaultValue={p.q} placeholder="File, customer, BL / AWB, container, declaration, vessel" /></label>
        {pick('status', 'Any stage', [...STAGES])}
        {pick('service', 'Any service', [...ENUMS.service])}
        {pick('customer', 'Any customer', customers)}
        {pick('line', 'Any line', lines)}
        {pick('officer', 'Any officer', [['none', 'No officer'], ...staff.filter((s) => s.active).map((s): [string, string] => [s.id, s.full_name])])}
        {pick('next', 'Next action with anyone', staff.filter((s) => s.active).map((s): [string, string] => [s.id, s.full_name]))}
        {pick('sla', 'Late or not', [['bad', 'Late'], ['warn', 'At risk'], ['ok', 'On track']])}
        {pick('month', 'Any operation month', [['open', 'Not cleared, moves on'], ...months.map((k): [string, string] => [k, monthName(k)])])}
        <button className="btn pri">Filter</button>
        {filtered && <Link href={`/shipments?view=${view}${group ? `&group=${group.k}` : ''}`} className="btn">Clear</Link>}
      </form>
      {chips.length > 0 && <div className="chips" role="group" aria-label="Filters in use">{chips.map(([k, t]) => <Link key={k} href={`/shipments?${query({ [k]: '' })}`} className="chip" aria-label={`Remove filter: ${t}`}>{t}<Icon name="x" size={14} /></Link>)}</div>}
      <form action={bulkUpdate} className="card own">
        <Back to={here} />
        {shown.length === 0 ? all.length ? <Empty icon="search" action={<Link href={`/shipments?view=all`} className="btn">Show everything</Link>}>No files match. Remove a filter or choose another view.</Empty> : <Empty icon="ship" action={<Link href="/intake" className="btn acc">Drop a folder</Link>}>No files yet. Drop a folder of papers, import your Excel register, or open a file by hand.</Empty> : (
          <Table excel={false}>
            <thead><tr>{write && <th><CheckAll /></th>}<th className="pin">File</th><th>Customer</th><th>Stage</th><th>Late or at risk</th><th>BL / AWB · declaration</th><th>Vessel · ETA / ATA</th><th>Boxes</th><th>Free time</th>{prices && <th>Payments</th>}<th>Operation month</th><th>Next action</th><th>Officer</th>{prices && <th className="r">Margin</th>}</tr></thead>
            <tbody>{shown.map((o) => {
              const left = freeDaysLeft(o, cfg), done = completedOn(o), overdue = !!o.next_action_due && Date.parse(o.next_action_due) < Date.now();
              return (
                <tr key={o.id} className="hover">
                  {write && <td><input type="checkbox" name="ids" value={o.id} aria-label={`Tick ${o.file_ref}`} /></td>}
                  <td className="pin"><Link href={`/shipments/${o.id}`} className="mono go">{o.file_ref}</Link><div className="xs muted">{regimeOf(o) ?? o.service_type}{o.mode ? ` · ${o.mode}` : ''}{o.register_no ? ` · reg. ${o.register_no}` : ''}</div></td>
                  <td>{o.customer_name}<div className="xs muted clip">{o.cargo_description}</div></td>
                  <td><StageMini status={o.status} /><div>{o.status}</div></td>
                  <td>{o.status === 'Invoiced' || o.status === 'Closed' ? <span className="xs muted">—</span> : <Flags flags={evaluate(o, cfg)} max={2} />}</td>
                  <td className="mono"><span className="sel">{o.bl_or_awb_no ?? '—'}</span><div className="xs muted sel">{o.declaration_no ?? ''}</div></td>
                  <td>{o.vessel_or_flight ?? '—'}<div className="xs muted">{o.ata ? `ATA ${fmtDate(o.ata)}` : o.eta ? `ETA ${fmtDate(o.eta)}` : ''}</div></td>
                  <td>{o.containers || o.container_spec || '—'}{o.teu > 0 && <div className="xs muted">{o.teu} TEU</div>}</td>
                  <td>{left === null ? <span className="xs muted">—</span> : <Pill cls={left <= cfg.freeRed ? 'bad' : left <= cfg.freeAmber ? 'warn' : 'ok'}>{left < 0 ? `${-left} d over` : `${left} d left`}</Pill>}</td>
                  {prices && <td>{o.open_payments ? <Pill cls={o.payments_to_approve ? 'warn' : 'info'}>{o.open_payments} open</Pill> : <span className="xs muted">—</span>}</td>}
                  <td>{done ? monthName(done) : <span className="muted">Moves on</span>}{o.operation_date && <div className="xs muted">{fmtDate(o.operation_date)}</div>}</td>
                  <td className="wrap">{o.next_action ?? <span className="muted">—</span>}{o.next_action_due && <div className={`xs ${overdue ? 'late' : 'muted'}`}>{relTime(o.next_action_due)}</div>}</td>
                  <td><Person name={o.assigned_officer_name} /></td>
                  {prices && <td className="r">{money(o.margin, o.currency)}</td>}
                </tr>);
            })}</tbody>
          </Table>
        )}
        {shown.length > 0 && <div className="row between pad end">
          {write ? <div className="row">
            <span className="strong">Ticked files:</span>
            <select name="bulk_officer" className="input auto" aria-label="Give to officer"><option value="">Give to officer…</option>{staff.filter((s) => s.active).map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}</select>
            <select name="bulk_lead" className="input auto" aria-label="Set the desk lead"><option value="">Set the desk lead…</option>{staff.filter((s) => s.active && canLead(s.role)).map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}</select>
            <select name="bulk_next" className="input auto" aria-label="Give the next action to"><option value="">Give the next action to…</option>{staff.filter((s) => s.active).map((s) => <option key={s.id} value={s.id}>{s.full_name}{s.desk === 'Support' ? ` · ${s.role}` : ''}</option>)}</select>
            <select name="bulk_field" className="input auto" aria-label="Which date"><option value="">Set a date…</option><option value="ata">Arrived (ATA)</option><option value="eta">ETA</option><option value="trucks_requested_on">Trucks requested</option><option value="trucks_received_on">Trucks received</option><option value="operation_date">Operation date</option></select>
            <DateBox name="bulk_date" className="auto" aria-label="Date" />
            <SubmitButton className="btn pri">Apply</SubmitButton>
          </div> : <span />}
          {pages > 1 && <nav className="row" aria-label="Pages">{page > 1 && <Link className="btn sm" href={`/shipments?${query({ page: String(page - 1) })}`}><Icon name="left" size={16} /> Back</Link>}Page {page} of {pages}{page < pages && <Link className="btn sm" href={`/shipments?${query({ page: String(page + 1) })}`}>Next <Icon name="right" size={16} /></Link>}</nav>}
        </div>}
      </form>
    </>
  );
}
