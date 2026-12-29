import { cashStep, containerStep, transportStep } from '@/app/actions';
import { Back, Field, Popover } from '@/components/form';
import { FileField } from '@/components/FileField';
import { Icon } from '@/components/Icon';
import { Pill } from '@/components/ui';
import { SendForm } from '@/components/SendForm';
import { SubmitButton } from '@/components/SubmitButton';
import { fmtDateTime, money } from '@/lib/format';
import type { Tables } from '@/lib/database.types';

/** Nearly always it is now. Another time is one tap away. */
const When = () => <details><summary className="small">It was at another time</summary><Field label="When (empty = now)" name="at" type="datetime-local" /></details>;
const Hide = (v: Record<string, string>) => Object.entries(v).map(([k, x]) => <input key={k} type="hidden" name={k} value={x} />);

/** "Left the port" and "Empty returned". The sheet asks once, so a wrong tap does nothing. */
export function ContainerOut({ c, empty, back }: { c: { id: string; shipment_id: string; container_no: string }; empty?: boolean; back: string }) {
  const word = empty ? 'Empty returned' : 'Left the port';
  return (
    <Popover label={<><Icon name={empty ? 'undo' : 'right'} size={20} />{word}</>} title={`${c.container_no}: ${word.toLowerCase()}`} cls="btn pri wide">
      <SendForm action={containerStep}>
        {Hide({ id: c.id, shipment_id: c.shipment_id, step: empty ? 'empty' : 'out' })}<Back to={back} />
        <FileField big multiple label={empty ? 'Photo of the return slip (optional)' : 'Photo of the container or gate pass (optional)'} name="photos" accept="image/*" folder={c.shipment_id} />
        <When />
        <SubmitButton className="btn acc wide">{empty ? 'Yes, it is back' : 'Yes, it left the port'}</SubmitButton>
      </SendForm>
    </Popover>
  );
}

/** A truck: who drives, one tap to call, and the next step. */
export function TruckActions({ j, container, back }: { j: Tables<'transport_jobs'>; container: string; back: string }) {
  const done = j.status === 'Delivered', gone = j.status !== 'Planned';
  const base = { id: j.id, shipment_id: j.shipment_id, truck: j.truck_no ?? j.transporter };
  const deliver = (
    <Popover label={<><Icon name="camera" size={20} />{done ? 'Add the photo' : 'Delivered'}</>} title={done ? 'Delivery photo' : `${base.truck}: delivered`} cls={`btn wide ${gone ? 'acc' : ''}`}>
      <SendForm action={transportStep}>
        {Hide({ ...base, status: 'Delivered' })}<Back to={back} />
        <FileField big multiple required={done} label="Photo of the signed waybill" name="pod" folder={j.shipment_id} />
        {!done && <><p className="small muted">No photo now? Save without it. The truck then stays on the list until the photo is in.</p><When /></>}
        <SubmitButton className="btn acc wide">{done ? 'Save the photo' : 'Yes, it is delivered'}</SubmitButton>
      </SendForm>
    </Popover>);
  return (
    <>
      <div className="row between"><b className="big-n">{j.truck_no ?? j.transporter}</b><Pill v={j.status}>{done ? `Delivered ${fmtDateTime(j.delivered_at)}` : undefined}</Pill></div>
      <p className="small">{[j.truck_no && j.transporter, container, j.driver_name].filter(Boolean).join(' · ')}{j.delivery_address && <><br />To: {j.delivery_address}</>}</p>
      <div className="fbtns">
        {j.driver_phone && !done && <a className="btn wide" href={`tel:${j.driver_phone.replace(/[^\d+]/g, '')}`}><Icon name="phone" size={20} />Call {j.driver_name?.split(' ')[0] ?? 'the driver'}</a>}
        {!gone && <Popover label={<><Icon name="truck" size={20} />Truck left</>} title={`${base.truck}: on the way`} cls="btn acc wide">
          <SendForm action={transportStep}>{Hide({ ...base, status: 'Dispatched' })}<Back to={back} /><p>The truck is loaded and on its way.</p><When /><SubmitButton className="btn acc wide">Yes, it left</SubmitButton></SendForm>
        </Popover>}
        {deliver}
      </div>
    </>
  );
}

/** Hands in the receipts of a cash advance. */
export function CashOut({ c, back }: { c: Pick<Tables<'cash_advances'>, 'id' | 'amount'>; back: string }) {
  return (
    <Popover label={<><Icon name="camera" size={20} />Hand in receipts</>} title={`Receipts for ${money(c.amount)}`} cls="btn acc wide">
      <SendForm action={cashStep}>
        {Hide({ id: c.id, step: 'retire' })}<Back to={back} />
        <FileField big multiple label="Photo of every receipt" name="receipts" />
        <Field label="Amount spent (GHS)" name="amount_spent" type="number" min="0" required />
        <Field label="Cash you bring back (GHS)" name="balance_returned" type="number" min="0" hint="Leave empty: the rest of the advance" />
        <SubmitButton className="btn acc wide">Save</SubmitButton>
      </SendForm>
    </Popover>
  );
}
