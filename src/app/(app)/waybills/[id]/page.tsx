import Link from 'next/link';
import { notFound } from 'next/navigation';
import { saveWaybill, waybillStep } from '@/app/actions';
import { Back, Field, Popover } from '@/components/form';
import { FileField } from '@/components/FileField';
import { SendForm } from '@/components/SendForm';
import { SubmitButton } from '@/components/SubmitButton';
import { PageHead, Pill } from '@/components/ui';
import { WaybillButtons } from '@/components/WaybillButtons';
import { requireMe } from '@/lib/auth';
import { isId, loadStaff, ok } from '@/lib/data';
import { canWork, isManager } from '@/lib/roles';
import { db } from '@/lib/supabase/server';
import { CONDITIONS, itemsOf, MAX_ITEMS, PACKAGES, type Waybill } from '@/lib/waybill/parts';
import { WAYBILL_CLS } from '../status';

export const metadata = { title: 'Waybill (CMR)' };

/** Words used on earlier waybills, offered while typing. */
const REMEMBER = ['terminal', 'transporter', 'truck_no', 'driver_name', 'delivery_address', 'receiver_contact'] as const;

export default async function WaybillPage(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params, me = await requireMe(), sb = db();
  if (!isId(id)) notFound();
  const [{ data: w }, { data: past }, staff] = ok(await Promise.all([
    sb.from('waybills').select('*').eq('id', id).eq('archived', false).maybeSingle(),
    sb.from('waybills').select(REMEMBER.join(',') as '*').eq('archived', false).order('created_at', { ascending: false }).limit(500), loadStaff()]));
  if (!w) notFound();
  const role = me.profile.role, here = `/waybills/${id}`, open = w.status === 'Draft' || w.status === 'Printed';
  const write = canWork(role, 'papers') && (open || (w.status === 'Signed' && isManager(role)));
  const sign = open && canWork(role, 'papers') && (!w.transport_job_id || canWork(role, 'field'));
  const items = itemsOf(w), lines = Math.min(MAX_ITEMS, Math.max(3, items.length + 1));
  const known = (k: (typeof REMEMBER)[number]) => [...new Set((past as Waybill[]).map((p) => p[k]).filter((v): v is string => !!v))].slice(0, 100);
  /** A text box of the waybill that offers what was typed before. */
  const F = (label: string, name: keyof Waybill, o: { hint?: string; wide?: boolean; type?: string; list?: string[] } = {}) => {
    const { list, ...rest } = o;
    return !list ? <Field label={label} name={name} defaultValue={w[name] as string | null} disabled={!write} {...rest} />
      : <label className={`fld ${o.wide ? 'wide' : ''}`}><span>{label}</span><input name={name} defaultValue={(w[name] as string | null) ?? ''} disabled={!write} list={`l-${name}`} autoComplete="off" /><datalist id={`l-${name}`}>{list.map((v) => <option key={v} value={v} />)}</datalist>{o.hint && <span className="stamp">{o.hint}</span>}</label>;
  };
  const conditions = <div className="form-grid">{CONDITIONS.map((c) => <label key={c} className="fld tick"><input type="checkbox" name="conditions" value={c} defaultChecked={w.conditions.includes(c)} />{c}</label>)}</div>;
  const ids = <><input type="hidden" name="id" value={id} /><Back to={here} /></>;
  return (
    <>
      <PageHead mono title={w.waybill_no} crumb={<><Link href="/waybills">Waybill (CMR)</Link> / <Link href={`/shipments/${w.shipment_id}?tab=field`}>{w.job_ref}</Link></>}
        sub={<div className="row"><b>{w.client}</b><Pill cls={WAYBILL_CLS[w.status]}>{w.status}</Pill>{w.signed_doc_id && <a href={`/files/${w.signed_doc_id}`} target="_blank" rel="noreferrer">Signed copy</a>}</div>}
        actions={w.status === 'Cancelled' ? undefined : <>
          <WaybillButtons ids={[id]} form="waybill" />
          {sign && <Popover label="Add the signed copy" title="The goods are delivered" cls="btn">
            <SendForm action={waybillStep}>{ids}<input type="hidden" name="step" value="sign" />
              <FileField big multiple required label="Photo or scan of the signed waybill" name="pod" folder={w.shipment_id} />
              <Field label="Received by" name="received_by" defaultValue={w.received_by} />
              <p className="strong">Condition on delivery</p>{conditions}
              <Field label="Remarks" name="remarks" defaultValue={w.remarks} /><Field label="Delivered when (empty = now)" name="at" type="datetime-local" />
              {w.transport_job_id && <p className="small muted">The truck is then also marked as delivered.</p>}
              <SubmitButton className="btn acc wide">Save the signed copy</SubmitButton></SendForm></Popover>}
        </>} />
      {w.status === 'Cancelled' && <p className="callout orange">This waybill is cancelled. It cannot be printed. Make a new one from the list.</p>}
      {w.status === 'Signed' && <p className="callout green">Delivered and signed.{isManager(role) ? ' Only a manager can still change it.' : ' It can no longer be changed.'}</p>}
      {w.status === 'Printed' && <p className="callout">Already printed. If you change something, print it again. The number stays the same.</p>}

      <form action={saveWaybill} id="waybill" className={`stack lg ${write ? '' : 'own'}`}>{ids}
        <section className="card pad stack"><h2>A. Job and customs clearance</h2><div className="form-grid">
          <Field label="Date of delivery" name="delivery_date" type="date" defaultValue={w.delivery_date} required disabled={!write} />{F('Client / importer', 'client')}{F('Client ref. / order no.', 'client_ref')}{F('Bill of entry no.', 'declaration_no')}
          {F('Date of customs release', 'release_date', { type: 'date' })}{F('BL / AWB / CN no.', 'bl_no')}{F('Vessel / flight / truck', 'vessel')}{F('Port / point of discharge', 'discharge_point')}{F('Terminal / depot / warehouse', 'terminal', { list: known('terminal') })}</div></section>
        <section className="card pad stack"><h2>B. Consignor and consignee</h2><div className="form-grid">
          {F('Consignor / shipper', 'shipper')}{F('Importer / receiver', 'receiver')}{F('Contact person at the receiver', 'receiver_contact', { list: known('receiver_contact') })}{F('Telephone / email', 'receiver_phone')}{F('Delivery address', 'delivery_address', { wide: true, list: known('delivery_address') })}</div></section>
        <section className="card pad stack"><h2>C. Transport, container and seals</h2><div className="form-grid">
          {F('Vehicle and trailer reg. no.', 'truck_no', { list: known('truck_no'), hint: write ? 'A truck we know fills in its driver when you save' : undefined })}{F('Transporter / haulier', 'transporter', { list: known('transporter') })}{F('Driver name', 'driver_name', { list: known('driver_name') })}{F('Driver mobile no.', 'driver_phone', { type: 'tel' })}{F('Driver licence / ID no.', 'driver_id_no')}
          {F('Container size / type', 'container_size')}{F('Container no. 1', 'container_no')}{F('Container no. 2', 'container_no_2')}{F('Seal no(s). on departure', 'seal_departure')}{F('Seal no(s). on arrival', 'seal_arrival')}</div></section>
        <section className="card pad stack"><h2>D. Goods delivered</h2>
          {Array.from({ length: lines }, (_, i) => { const g = items[i] ?? {}; const B = (label: string, k: keyof typeof g, type = 'text') => (
            <label className="fld" style={k === 'goods' ? { gridColumn: 'span 2' } : undefined}><span>{label}</span><input name={`${k}_${i}`} type={type} min={type === 'number' ? 0 : undefined} step={type === 'number' ? 'any' : undefined} defaultValue={g[k] ?? ''} disabled={!write} list={k === 'type' ? 'l-packages' : undefined} aria-label={`${label}, line ${i + 1}`} /></label>);
            return <div key={i} className="form-grid small-boxes" role="group" aria-label={`Goods, line ${i + 1}`}>{B('Description of goods', 'goods')}{B('Marks and numbers', 'marks')}{B('No. of packages', 'pkgs', 'number')}{B('Package type', 'type')}{B('Gross weight (kg)', 'kg', 'number')}{B('Volume (CBM)', 'cbm', 'number')}</div>; })}
          <datalist id="l-packages">{PACKAGES.map((v) => <option key={v} value={v} />)}</datalist>
          <p className="small muted">The total is worked out on the paper. After saving, an empty line is added, up to {MAX_ITEMS}.</p></section>
        <section className="card pad stack"><h2>E. Condition on delivery</h2><p className="small muted">Leave this empty before the truck leaves: the receiver ticks it on the paper.</p>
          <fieldset disabled={!write}>{conditions}</fieldset>{F('Remarks', 'remarks', { type: 'textarea' })}</section>
        <section className="card pad stack"><h2>F. Names under the signatures</h2><div className="form-grid">{F('Received by', 'received_by')}{F('Verified by (Connex Africa officer)', 'officer_name', { list: staff.filter((p) => p.active).map((p) => p.full_name) })}</div></section>
        {write && <div className="row"><SubmitButton className="btn acc">Save the waybill</SubmitButton></div>}
      </form>
      {open && canWork(role, 'papers') && <div className="row">
        <form action={waybillStep}>{ids}<input type="hidden" name="step" value="refill" /><SubmitButton className="btn">Fill the empty boxes from the file</SubmitButton></form>
        <Popover label="Cancel this waybill" cls="btn"><form action={waybillStep} className="stack">{ids}<input type="hidden" name="step" value="cancel" /><p>It stays in the list as cancelled and can no longer be printed.</p><SubmitButton className="btn danger">Yes, cancel it</SubmitButton></form></Popover></div>}
    </>
  );
}
