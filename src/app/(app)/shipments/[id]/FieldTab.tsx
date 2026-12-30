import Link from 'next/link';
import { addTransportJob, transportStep, addMovement, createWaybills } from '@/app/actions';
import { WaybillButtons } from '@/components/WaybillButtons';
import { WAYBILL_CLS } from '../../waybills/status';
import { ENUMS } from '@/lib/constants';
import { fmtDate, fmtDateTime, money } from '@/lib/format';
import { Field, Select, Popover, Back } from '@/components/form';
import { FileField } from '@/components/FileField';
import { Empty, Pill } from '@/components/ui';
import { canSeePrices, canWork } from '@/lib/roles';
import type { Ctx } from './data';
import { Table } from '@/components/Table';
import { x } from '@/lib/cells';
import { SubmitButton } from '@/components/SubmitButton';

export function FieldTab({ me, file, names, here }: Ctx) {
  const prices = canSeePrices(me.profile.role);
  const box = new Map(file.containers.map((c) => [c.id, c.container_no]));
  return (
    <div className={`stack lg ${canWork(me.profile.role, 'field') ? '' : 'readonly'}`}>
      <section className="stack">
        <h2>Transport jobs</h2>
        {file.jobs.length === 0 ? <Empty icon="truck">No trucks booked on this file.</Empty> : (
          <Table excel={`Trucks ${file.s.file_ref}`}>
            <thead><tr><th>Transporter</th><th>Truck and driver</th><th>Container</th>{prices && <th className="r">Rate</th>}<th>Pickup</th><th>Delivered</th><th>Status</th><th /></tr></thead>
            <tbody>{file.jobs.map((j) => (
              <tr key={j.id}>
                <td {...x(j.transporter, { 'Delivery address': j.delivery_address })}><b>{j.transporter}</b><div className="xs muted">{j.delivery_address}</div></td>
                <td className="small" {...x(j.truck_no, { Driver: j.driver_name, 'Driver phone': j.driver_phone })}>{j.truck_no ?? '—'}<div className="xs muted">{[j.driver_name, j.driver_phone].filter(Boolean).join(' · ')}</div></td>
                <td className="mono small">{j.container_id ? box.get(j.container_id) ?? '—' : 'Loose cargo'}</td>
                {prices && <td className="r" {...x(j.rate)}>{money(j.rate)}</td>}
                <td className="small">{fmtDateTime(j.pickup_at)}</td>
                <td className="small" {...x(j.delivered_at, { 'Proof of delivery': j.pod_doc_id ? 'Yes' : 'No' })}>{fmtDateTime(j.delivered_at)}{j.pod_doc_id ? <div className="xs"><a href={`/files/${j.pod_doc_id}`} target="_blank" rel="noreferrer">Proof of delivery</a></div> : j.status === 'Delivered' && <div className="xs late">No proof of delivery</div>}</td>
                <td><Pill v={j.status} /></td>
                <td>{!['Delivered', 'Cancelled'].includes(j.status) && (
                  <Popover label="Update">
                    <form action={transportStep} className="stack">
                      <input type="hidden" name="id" value={j.id} /><input type="hidden" name="shipment_id" value={file.s.id} /><Back to={here} />
                      <Select label="Status" name="status" options={ENUMS.transport.filter((x) => x !== 'Planned')} defaultValue={j.status === 'Planned' ? 'Dispatched' : 'Delivered'} />
                      <Field label="When (empty = now)" name="at" type="datetime-local" />
                      <FileField label="Proof of delivery, if delivered" name="pod" folder={file.s.id} />
                      <SubmitButton className="btn acc">Save</SubmitButton>
                    </form>
                  </Popover>)}</td>
              </tr>))}</tbody>
          </Table>)}
        <details className="card pad">
          <summary>Book a truck</summary>
          <form action={addTransportJob} className="stack">
            <input type="hidden" name="shipment_id" value={file.s.id} /><Back to={here} />
            <div className="form-grid">
              <Field label="Transporter" name="transporter" required />
              <Select label="Container" name="container_id" options={file.containers.map((c) => ({ value: c.id!, label: c.container_no! }))} blank="Loose cargo" />
              <Field label="Truck no." name="truck_no" />
              <Field label="Driver" name="driver_name" />
              <Field label="Driver phone" name="driver_phone" type="tel" />
              {prices && <Field label="Rate (GHS)" name="rate" type="number" min="0" />}
              <Field label="Pickup" name="pickup_at" type="datetime-local" />
              <Field label="Delivery address" name="delivery_address" />
            </div>
            <div><SubmitButton className="btn pri">Book truck</SubmitButton></div>
          </form>
        </details>
      </section>
      <section className="stack">
        <h2>Waybills (CMR)</h2>
        {file.waybills.length === 0 ? <p className="small muted">No waybills yet. Booking a truck makes one.</p> : (
          <Table excel={`Waybills ${file.s.file_ref}`}>
            <thead><tr><th>Waybill</th><th>Container</th><th>Truck and driver</th><th>Delivery</th><th>Status</th><th /></tr></thead>
            <tbody>{file.waybills.map((w) => (
              <tr key={w.id}><td><Link href={`/waybills/${w.id}`} className="mono go">{w.waybill_no}</Link></td><td className="mono small">{w.container_no ?? '—'}</td>
                <td className="small" {...x(w.truck_no, { Driver: w.driver_name })}>{w.truck_no ?? '—'}<div className="xs muted">{w.driver_name}</div></td><td>{fmtDate(w.delivery_date)}</td>
                <td><Pill cls={WAYBILL_CLS[w.status]}>{w.status}</Pill></td>
                <td>{w.status !== 'Cancelled' && <div className="actions-cell"><WaybillButtons ids={[w.id]} small name={w.waybill_no} /></div>}</td></tr>))}</tbody>
          </Table>)}
        {canWork(me.profile.role, 'papers') && <form action={createWaybills} className="own row"><input type="hidden" name="shipment_id" value={file.s.id} /><Back to={here} /><SubmitButton className="btn">Make waybills for this file</SubmitButton></form>}
      </section>
      <section className="stack">
        <h2>Warehouse movements</h2>
        {file.moves.length === 0 ? <p className="small muted">No goods moved through the warehouse on this file.</p> : (
          <Table excel={`Warehouse movements ${file.s.file_ref}`}>
            <thead><tr><th>When</th><th>Movement</th><th>Item</th><th className="r">Quantity</th><th>Location</th><th>Condition</th><th>By</th></tr></thead>
            <tbody>{file.moves.map((m) => (
              <tr key={m.id}><td className="small">{fmtDateTime(m.moved_at)}</td><td>{m.movement_type}</td><td>{m.item}</td><td className="r" {...x(m.quantity, { Unit: m.unit })}>{m.quantity.toLocaleString('en-GB')} {m.unit}</td><td>{m.location ?? '—'}</td>
                <td className="wrap small" {...x(m.condition_notes)}>{m.condition_notes ?? '—'}{m.photo_file_id && <> · <a href={`/files/${m.photo_file_id}`} target="_blank" rel="noreferrer">Photo</a></>}</td><td className="small">{names.get(m.handled_by ?? '') ?? '—'}</td></tr>))}</tbody>
          </Table>)}
        <div><Popover label="Record a movement" cls="btn">
          <form action={addMovement} className="stack">
            <input type="hidden" name="shipment_id" value={file.s.id} /><input type="hidden" name="customer_id" value={file.s.customer_id} /><Back to={here} />
            <Select label="Movement" name="movement_type" options={ENUMS.movement} defaultValue="Receipt" />
            <Field label="Item" name="item" required />
            <Field label="Quantity" name="quantity" type="number" required />
            <Field label="Unit" name="unit" defaultValue="pcs" />
            <Field label="Location" name="location" placeholder="Bay B-04" />
            <Field label="Condition" name="condition_notes" />
            <FileField label="Photo" name="photo" accept="image/*" folder={file.s.id} />
            <SubmitButton className="btn pri">Save</SubmitButton>
          </form>
        </Popover></div>
      </section>
    </div>
  );
}
