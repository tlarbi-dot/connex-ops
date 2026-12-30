import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireMe } from '@/lib/auth';
import { canWork } from '@/lib/roles';
import { cashStatus, every, loadSettings, loadWorkingFacts, noPrices, ok, staffMap } from '@/lib/data';
import { fmtDate, fmtDateTime, isPast, money, relTime } from '@/lib/format';
import { db } from '@/lib/supabase/server';
import { Empty, PageHead, Pill, one, type SP } from '@/components/ui';
import { ExcelButton } from '@/components/ExcelButton';
import { Glyph } from '@/components/Glyph';
import { Icon } from '@/components/Icon';
import { CashOut, ContainerOut, TruckActions } from './parts';
import { freeTime } from './free-time';

export const metadata = { title: 'My work' };
const FIRST = 15;

/** What is to be done outside the office, most urgent first. Made for a phone in one hand. */
export default async function FieldPage(props: { searchParams: Promise<SP> }) {
  const sp = await props.searchParams;
  const me = await requireMe();
  if (!canWork(me.profile.role, 'field')) redirect('/dashboard');
  const sb = db(), hide = await noPrices(), clerk = me.profile.role === 'Field Clerk';
  const [facts, settings, names, trucks, boxes, cash] = await Promise.all([
    loadWorkingFacts(), loadSettings(), staffMap(),
    every((a, b) => (hide ? sb.rpc('field_trucks') : sb.from('transport_jobs').select('*').eq('archived', false).or('status.in.(Planned,Dispatched,"In transit"),and(status.eq.Delivered,pod_doc_id.is.null)')).order('pickup_at', { nullsFirst: false }).order('id').range(a, b)),
    every((a, b) => sb.from('container_status').select('id, shipment_id, container_no, size_type, discharge_date, free_time_end, free_days_left, gated_out_at, empty_return_due, empty_returned_at').is('empty_returned_at', null).order('free_time_end', { nullsFirst: false }).order('id').range(a, b)),
    sb.from('cash_advances').select('*').eq('officer_id', me.profile.id).eq('archived', false).in('status', ['Requested', 'Issued', 'Overdue']).order('retire_due').then((r) => ok(r).data ?? []),
  ]);
  const file = new Map(facts.map((f) => [f.id, f]));
  const flag = freeTime(settings), today = new Date().toISOString().slice(0, 10);

  // Search: a file, container, BL or customer. One hit opens at once.
  const q = (one(sp.q) ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  const hits = q ? facts.filter((f) => [f.file_ref, f.bl_or_awb_no, f.declaration_no, f.customer_name, ...(f.container_nos ?? [])].some((v) => v?.toLowerCase().includes(q))) : [];
  if (hits.length === 1) redirect(`/field/${hits[0]!.id}`);

  const tasks = facts.filter((f) => f.next_action_owner_id === me.profile.id).sort((a, b) => (a.next_action_due ?? '9').localeCompare(b.next_action_due ?? '9'));
  // The files with my name on them come first in every list.
  const mine = new Set([...tasks, ...facts.filter((f) => f.assigned_officer_id === me.profile.id)].map((f) => f.id));
  const first = <T extends { shipment_id: string | null }>(xs: T[]) => [...xs.filter((x) => mine.has(x.shipment_id!)), ...xs.filter((x) => !mine.has(x.shipment_id!))];
  const road = first(trucks.filter((t) => file.has(t.shipment_id)));
  const moving = road.filter((t) => t.status !== 'Delivered'), noPhoto = road.filter((t) => t.status === 'Delivered');
  // Only what has arrived: a container that is still at sea cannot leave the port.
  const port = first(boxes.filter((c) => { const f = file.get(c.shipment_id!); return !c.gated_out_at && f && (c.discharge_date || (f.ata && f.ata <= today)); }));
  const empties = boxes.filter((c) => c.gated_out_at && c.empty_return_due).sort((a, b) => a.empty_return_due!.localeCompare(b.empty_return_due!));
  const money_ = cash.map((c) => ({ ...c, status: cashStatus(c) }));
  const refs = new Map(facts.map((f) => [f.id, f.file_ref]));
  const no = new Map(boxes.map((c) => [c.id, c.container_no]));
  const box = (id: string | null) => (id ? no.get(id) ?? 'Container' : 'Loose cargo');
  const all = one(sp.all) === '1';
  const cut = <T,>(xs: T[]) => (all ? xs : xs.slice(0, FIRST));
  const more = (n: number) => !all && n > FIRST && <Link className="btn wide" href="/field?all=1">Show all {n}</Link>;
  const title = (id: string) => <Link className="ftitle" href={`/field/${id}`}><b className="mono">{file.get(id)?.file_ref}</b><span className="small muted">{file.get(id)?.customer_name}</span><Icon name="right" size={20} /></Link>;
  const min = (v?: string | null) => (v ? new Date(v).toISOString().slice(0, 16) : null);

  return (
    <>
      <PageHead title={clerk ? 'My work' : 'Field work'} sub={<>{tasks.length ? `${tasks.length} to do` : 'Nothing with your name on it'}, {moving.length} truck{moving.length === 1 ? '' : 's'} moving, {port.length} container{port.length === 1 ? '' : 's'} in port</>} />
      <div className="field">
      <form action="/field" className="row fsearch" role="search">
        <label className="search"><Icon name="search" /><span className="sr">Find a file</span><input name="q" type="search" defaultValue={one(sp.q)} placeholder="File, container, BL or customer" /></label>
        <button className="btn pri">Find</button>
      </form>

      {q && <section className="fsec"><h2>Found</h2>
        {hits.length === 0 ? <Empty icon="search">No open file matches “{one(sp.q)}”.</Empty> : hits.slice(0, 30).map((f) => (
          <article className="card fcard" key={f.id}>{title(f.id)}<p className="small"><Pill v={f.status} /> {f.container_nos?.slice(0, 3).join(', ')}</p></article>))}
        {hits.length > 30 && <p className="small muted">{hits.length - 30} more. Type a longer number.</p>}
      </section>}

      <section className="fsec"><h2><Glyph name="tasks" size={30} />To do <span className="count">{tasks.length}</span></h2>
        {tasks.length === 0 ? <Empty icon="done">Nothing is waiting for you.</Empty> : cut(tasks).map((f) => (
          <article className={`card fcard ${isPast(f.next_action_due) ? 'urgent' : ''}`} key={f.id}>{title(f.id)}
            <p className="fdo">{f.next_action}</p>
            <p className={`small ${isPast(f.next_action_due) ? 'late' : 'muted'}`}>{isPast(f.next_action_due) ? 'Late: was due' : 'Due'} {fmtDateTime(f.next_action_due)} ({relTime(f.next_action_due)})</p>
            <Link className="btn acc wide" href={`/field/${f.id}`}>Open</Link>
          </article>))}
        {more(tasks.length)}
      </section>

      {money_.length > 0 && <section className="fsec"><h2><Glyph name="cash" size={30} />My cash <span className="count">{money_.length}</span></h2>
        {money_.map((c) => (
          <article className={`card fcard ${c.status === 'Overdue' ? 'urgent' : ''}`} key={c.id}>
            <div className="row between"><b className="big-n">{money(c.amount)}</b><Pill v={c.status} /></div>
            <p>{c.purpose} <span className="small muted">· {refs.get(c.shipment_id) ?? 'File'}</span></p>
            {c.status === 'Requested' ? <p className="small muted">{c.approved_by ? 'Approved. Collect it from finance.' : 'Waiting for approval.'}</p>
              : <><p className={`small ${c.status === 'Overdue' ? 'late' : 'muted'}`}>Bring the receipts by {fmtDateTime(c.retire_due)} ({relTime(c.retire_due)})</p><CashOut c={c} back="/field" /></>}
          </article>))}
      </section>}

      <section className="fsec"><div className="row between"><h2><Glyph name="truck" size={30} />Trucks <span className="count">{moving.length}</span></h2>
        {moving.length > 0 && <ExcelButton name="Trucks moving" data={{ head: ['File', 'Customer', 'Transporter', 'Truck', 'Driver', 'Phone', 'Container', 'Status', 'Pickup', 'Delivery address'], rows: moving.map((t) => [refs.get(t.shipment_id) ?? null, file.get(t.shipment_id)!.customer_name, t.transporter, t.truck_no, t.driver_name, t.driver_phone, box(t.container_id), t.status, min(t.pickup_at), t.delivery_address]) }} />}</div>
        {moving.length === 0 ? <Empty icon="truck">No trucks are moving.</Empty> : cut(moving).map((t) => <article className="card fcard" key={t.id}>{title(t.shipment_id)}<TruckActions j={t} container={box(t.container_id)} back="/field" /></article>)}
        {more(moving.length)}
      </section>

      {noPhoto.length > 0 && <section className="fsec"><h2><Glyph name="camera" size={30} />Delivery photo missing <span className="count">{noPhoto.length}</span></h2>
        {cut(noPhoto).map((t) => <article className="card fcard" key={t.id}>{title(t.shipment_id)}<TruckActions j={t} container={box(t.container_id)} back="/field" /></article>)}
        {more(noPhoto.length)}
      </section>}

      <section className="fsec"><div className="row between"><h2><Glyph name="ship" size={30} />In port <span className="count">{port.length}</span></h2>
        {port.length > 0 && <ExcelButton name="Containers in port" data={{ head: ['File', 'Customer', 'Container', 'Size', 'Discharged', 'Free time ends', 'Days left'], rows: port.map((c) => [refs.get(c.shipment_id!) ?? null, file.get(c.shipment_id!)!.customer_name, c.container_no, c.size_type, c.discharge_date, c.free_time_end, c.free_days_left]) }} />}</div>
        {port.length === 0 ? <Empty icon="ship">No containers are waiting in port.</Empty> : cut(port).map((c) => (
          <article className={`card fcard ${flag(c.free_days_left)?.cls === 'bad' ? 'urgent' : ''}`} key={c.id}>{title(c.shipment_id!)}
            <div className="row between"><b className="mono big-n">{c.container_no}</b>{flag(c.free_days_left) && <Pill cls={flag(c.free_days_left)!.cls}>{flag(c.free_days_left)!.text}</Pill>}</div>
            <ContainerOut c={{ id: c.id!, shipment_id: c.shipment_id!, container_no: c.container_no! }} back="/field" />
          </article>))}
        {more(port.length)}
      </section>

      {empties.length > 0 && <section className="fsec"><h2><Glyph name="undo" size={30} />Empties to return <span className="count">{empties.length}</span></h2>
        {cut(empties).map((c) => (
          <article className={`card fcard ${c.empty_return_due! < today ? 'urgent' : ''}`} key={c.id}>{title(c.shipment_id!)}
            <div className="row between"><b className="mono big-n">{c.container_no}</b><span className={`small ${c.empty_return_due! < today ? 'late' : 'muted'}`}>Due {fmtDate(c.empty_return_due)}</span></div>
            <ContainerOut empty c={{ id: c.id!, shipment_id: c.shipment_id!, container_no: c.container_no! }} back="/field" />
          </article>))}
        {more(empties.length)}
      </section>}
      <p className="xs muted">{names.get(me.profile.id)} · times are Ghana time</p>
      </div>
    </>
  );
}
