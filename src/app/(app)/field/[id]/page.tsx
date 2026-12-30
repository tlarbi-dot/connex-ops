import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { addComment, addMovement, addPhotos, raiseException, requestCash } from '@/app/actions';
import { requireMe } from '@/lib/auth';
import { canWork } from '@/lib/roles';
import { isId, loadSettings, staffMap } from '@/lib/data';
import { ENUMS } from '@/lib/constants';
import { fmtDate, fmtDateTime, isPast, money, relTime } from '@/lib/format';
import { Back, Field, Popover, Select } from '@/components/form';
import { FileField } from '@/components/FileField';
import { Glyph, type GlyphName } from '@/components/Glyph';
import { Icon } from '@/components/Icon';
import { PageHead, Pill } from '@/components/ui';
import { SendForm } from '@/components/SendForm';
import { SubmitButton } from '@/components/SubmitButton';
import { WaybillButtons } from '@/components/WaybillButtons';
import { loadFile } from '../../shipments/[id]/data';
import { CashOut, ContainerOut, TruckActions } from '../parts';
import { freeTime } from '../free-time';

export const metadata = { title: 'Field work' };

/** What a photo can show, in plain words. */
const KINDS = [
  { value: 'Other', label: 'Cargo, seal or damage' }, { value: 'POD', label: 'Signed waybill (delivery)' }, { value: 'Receipt', label: 'Receipt' },
  { value: 'Delivery Order', label: 'Delivery order' }, { value: 'Release', label: 'Release' }, { value: 'Waybill', label: 'Waybill' }, { value: 'Permit', label: 'Permit' },
];

/** One file for somebody on their feet: big buttons, one thing each. Everything else is one tap away under "Full file". */
export default async function FieldFilePage(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const me = await requireMe();
  if (!isId(id)) notFound();
  if (!canWork(me.profile.role, 'field')) redirect(`/shipments/${id}`);
  const [file, names, settings] = await Promise.all([loadFile(id), staffMap(), loadSettings()]);
  const s = file.s;
  if (!s || s.archived) notFound();
  const here = `/field/${id}`, flag = freeTime(settings);
  const no = new Map(file.containers.map((c) => [c.id, c.container_no]));
  const jobs = file.jobs.filter((j) => j.status !== 'Cancelled').sort((a, b) => Number(a.status === 'Delivered' && !!a.pod_doc_id) - Number(b.status === 'Delivered' && !!b.pod_doc_id));
  const cash = file.cash.filter((c) => c.officer_id === me.profile.id && c.status !== 'Retired');
  const sent = file.docs.filter((d) => d.uploaded_by === me.profile.id && d.file_path).sort((a, b) => (b.received_at ?? '').localeCompare(a.received_at ?? '')).slice(0, 6);
  const tile = (icon: GlyphName, text: string) => <><Glyph name={icon} size={44} /><span>{text}</span></>;
  const ids = <><input type="hidden" name="shipment_id" value={id} /><Back to={here} /></>;
  return (
    <>
      <PageHead mono title={s.file_ref} crumb={<Link href="/field">Back to my work</Link>} sub={<><span>{s.customers?.name}</span> <Pill v={s.status} /></>}
        actions={<Link className="btn" href={`/shipments/${id}`}>Full file</Link>} />
      <div className="field">

      {s.next_action && <section className={`card fcard ${isPast(s.next_action_due) ? 'urgent' : ''}`}>
        <p className="small muted">Next action · {names.get(s.next_action_owner_id ?? '') ?? 'Nobody'}</p><p className="fdo">{s.next_action}</p>
        <p className={`small ${isPast(s.next_action_due) ? 'late' : 'muted'}`}>Due {fmtDateTime(s.next_action_due)} ({relTime(s.next_action_due)})</p>
      </section>}

      <div className="ftiles">
        <Popover label={tile('camera', 'Take a photo')} title="Photo" cls="btn acc tile">
          <SendForm action={addPhotos}>{ids}
            <FileField big multiple required label="One photo or several" name="photos" folder={id} />
            <Select label="What does it show?" name="doc_type" options={KINDS} defaultValue="Other" />
            <Field label="A few words (optional)" name="about" placeholder="e.g. Seal broken, MSKU1234565" />
            <SubmitButton className="btn acc wide">Save</SubmitButton></SendForm>
        </Popover>
        <Popover label={tile('note', 'Write a note')} title="Note for the team" cls="btn tile">
          <SendForm action={addComment}><input type="hidden" name="id" value={id} /><Back to={here} />
            <Field label="What should the team know?" name="body" type="textarea" required /><SubmitButton className="btn acc wide">Send</SubmitButton></SendForm>
        </Popover>
        <Popover label={tile('alert', 'Report a problem')} title="Report a problem" cls="btn tile">
          <SendForm action={raiseException}>{ids}<input type="hidden" name="said" value="Problem reported." />{s.assigned_officer_id && <input type="hidden" name="owner_id" value={s.assigned_officer_id} />}
            <Select label="What kind?" name="type" options={ENUMS.exception} blank="Choose…" required />
            <Field label="What happened?" name="description" type="textarea" required />
            <FileField big multiple label="Photo (optional)" name="photos" accept="image/*" folder={id} />
            <SubmitButton className="btn acc wide">Report</SubmitButton></SendForm>
        </Popover>
        <Popover label={tile('cash', 'Ask for cash')} title="Ask for cash" cls="btn tile">
          <SendForm action={requestCash}>{ids}
            <Field label="Amount (GHS)" name="amount" type="number" min="1" required /><Field label="What for?" name="purpose" required placeholder="e.g. Gate pass" />
            <SubmitButton className="btn acc wide">Ask</SubmitButton></SendForm>
        </Popover>
        {(['Receipt', 'Dispatch'] as const).map((t) => (
          <Popover key={t} label={tile('warehouse', t === 'Receipt' ? 'Goods in' : 'Goods out')} title={t === 'Receipt' ? 'Goods into the warehouse' : 'Goods out of the warehouse'} cls="btn tile">
            <SendForm action={addMovement}>{ids}<input type="hidden" name="customer_id" value={s.customer_id} /><input type="hidden" name="movement_type" value={t} />
              <Field label="What goods?" name="item" required defaultValue={s.cargo_description} />
              <div className="form-grid two keep2"><Field label="How many?" name="quantity" type="number" min="0.001" required /><Field label="Counted in" name="unit" defaultValue="pcs" /></div>
              <Field label="Place" name="location" placeholder="Bay B-04" /><Field label="Condition" name="condition_notes" placeholder="Good, wet, torn…" />
              <FileField big label="Photo (optional)" name="photo" accept="image/*" folder={id} />
              <SubmitButton className="btn acc wide">Save</SubmitButton></SendForm>
          </Popover>))}
      </div>

      {cash.length > 0 && <section className="fsec"><h2><Glyph name="cash" size={30} />My cash on this file</h2>{cash.map((c) => (
        <article className={`card fcard ${c.status === 'Overdue' ? 'urgent' : ''}`} key={c.id}><div className="row between"><b className="big-n">{money(c.amount)}</b><Pill v={c.status} /></div><p>{c.purpose}</p>
          {c.status === 'Requested' ? <p className="small muted">{c.approved_by ? 'Approved. Collect it from finance.' : 'Waiting for approval.'}</p> : <CashOut c={c} back={here} />}</article>))}</section>}

      <section className="fsec"><h2><Glyph name="ship" size={30} />Containers <span className="count">{file.containers.length}</span></h2>
        {file.containers.length === 0 && <p className="small muted">No containers on this file.</p>}
        {file.containers.map((c) => { const f = c.gated_out_at ? null : flag(c.free_days_left), row = { id: c.id!, shipment_id: id, container_no: c.container_no! }; return (
          <article className={`card fcard ${f?.cls === 'bad' ? 'urgent' : ''}`} key={c.id}>
            <div className="row between"><b className="mono big-n">{c.container_no}</b>{f && <Pill cls={f.cls}>{f.text}</Pill>}</div>
            <p className="small muted">{[c.size_type, c.seal_no && `Seal ${c.seal_no}`, !c.gated_out_at && c.free_time_end && `Free until ${fmtDate(c.free_time_end)}`].filter(Boolean).join(' · ') || 'No size or seal yet'}</p>
            {c.gated_out_at && <p className="small"><Icon name="check" size={16} /> Left the port {fmtDateTime(c.gated_out_at)}</p>}
            {c.empty_returned_at && <p className="small"><Icon name="check" size={16} /> Empty returned {fmtDateTime(c.empty_returned_at)}</p>}
            {!c.gated_out_at ? <ContainerOut c={row} back={here} /> : !c.empty_returned_at && <ContainerOut empty c={row} back={here} />}
          </article>); })}
      </section>

      <section className="fsec"><div className="row between"><h2><Glyph name="truck" size={30} />Trucks <span className="count">{jobs.length}</span></h2><Link className="btn sm" href={`/shipments/${id}?tab=field`}>Book a truck</Link></div>
        {jobs.length === 0 && <p className="small muted">No trucks booked on this file.</p>}
        {jobs.map((j) => <article className="card fcard" key={j.id}>{j.status === 'Delivered' && j.pod_doc_id
          ? <><div className="row between"><b className="big-n">{j.truck_no ?? j.transporter}</b><Pill v="Delivered" /></div><p className="small">{fmtDateTime(j.delivered_at)} · <a href={`/files/${j.pod_doc_id}`} target="_blank" rel="noreferrer">Proof of delivery</a></p></>
          : <TruckActions j={j} container={j.container_id ? no.get(j.container_id) ?? 'Container' : 'Loose cargo'} back={here} />}
          {file.waybills.filter((w) => w.transport_job_id === j.id && (w.status === 'Draft' || w.status === 'Printed')).map((w) => <div className="row" key={w.id}><Link href={`/waybills/${w.id}`}>Waybill</Link><WaybillButtons ids={[w.id]} small name={w.waybill_no} /></div>)}</article>)}
      </section>

      {sent.length > 0 && <section className="fsec"><h2>Sent by me</h2><ul className="card fsent">{sent.map((d) => (
        <li key={d.id}><a href={`/files/${d.id}`} target="_blank" rel="noreferrer"><Icon name="file" size={18} /><span>{d.file_name}</span></a><span className="xs muted">{fmtDateTime(d.received_at)}</span></li>))}</ul></section>}
      </div>
    </>
  );
}
