import { regimeOf } from '@/lib/regime';
import { ShipmentId } from '@/components/ShipmentId';
import { CurrencyRate } from '@/components/CurrencyRate';
import { completedOn, ratesOf } from '@/lib/metrics';
import { monthName } from '@/lib/monthly';
import { updateShipment } from '@/app/actions';
import { BOE_STATUSES, ENUMS, PERMIT_STATUSES } from '@/lib/constants';
import { formDefaults } from '@/lib/data';
import { fmtDateTime, money, toInputDate } from '@/lib/format';
import { Field, Select, Back } from '@/components/form';
import { Evidence } from '@/components/Evidence';
import { PermitDates } from '@/components/Permits';
import { permitsOf } from '@/lib/permits';
import { canAddBox, canFill, canWork } from '@/lib/roles';
import { IcumsCheck } from '@/components/IcumsCheck';
import { gateOf, ICUMS_BOXES, type IcumsBox } from '@/lib/icums';
import { describe } from '@/components/LimitRequests';
import type { Ctx } from './data';
import { SubmitButton } from '@/components/SubmitButton';

/** Dates that can move the file to another stage. */
const MOVES = ['permits', 'permits_applied_on', 'boe_submitted_on', 'boe_assessed_on', 'duty_paid_on', 'line_paid_on', 'cleared_on', 'delivered_at', 'invoiced_at', 'closed_at'] as const;

export function DetailsTab({ me, file, people, leads, here, names, settings }: Ctx) {
  const s = file.s, regime = regimeOf(s), { regimes } = formDefaults(settings), role = me.profile.role;
  const asked = file.limits.find((q) => q.kind === 'Quote' && q.status === 'Waiting');
  /** Boxes that belong to another role can be read but not changed. */
  const off = (column: string) => !canFill(role, column) || undefined;
  const done = completedOn(s);
  const mine = canFill(role, 'boe_submitted_on') || canFill(role, 'invoice_sent_on');
  /** Everybody who works on files may say why a part is late. */
  const late = canFill(role, 'delay_cargo');
  const delay = (column: 'delay_cargo' | 'delay_permits' | 'delay_customs' | 'delay_line' | 'delay_terminal' | 'delay_clearance' | 'delay_money', label = 'Reason for delay') =>
    <div className="delay"><Field label={label} name={column} disabled={off(column)} defaultValue={s[column]} placeholder={late ? 'If this part is late, say why' : undefined} /></div>;
  const mineNow = Object.fromEntries(ICUMS_BOXES.map(([k]) => [k, k === 'delivered_at' ? toInputDate(s[k]) : String(s[k] ?? '')])) as Record<IcumsBox, string>;
  const ends = file.containers.filter((c) => !c.gated_out_at && c.free_time_end).map((c) => c.free_time_end!).sort();
  return (<div className="stack lg">
    {canWork(role, 'file') && <IcumsCheck gate={gateOf(s)} id={s.id} here={here} mine={mineNow} may={ICUMS_BOXES.map((b) => b[0]).filter((k) => canFill(role, k))}
      boxes={file.containers.map((c) => c.container_no!)} mayBoxes={canAddBox(role)} freeEnd={ends[0] ?? null}
      last={s.icums_checked_at ? `${s.icums_status ?? 'No status'} · checked ${fmtDateTime(s.icums_checked_at)}` : null} />}
    <form action={updateShipment} className="stack lg">
      <input type="hidden" name="id" value={s.id} /><input type="hidden" name="of_service" value={s.service_type} /><Back to={here} />
      <fieldset>
        <legend>People</legend>
        <div className="form-grid">
          <Select label="Assigned officer" name="assigned_officer_id" disabled={off('assigned_officer_id')} options={people} defaultValue={s.assigned_officer_id} blank={s.assigned_officer_id ? undefined : 'Nobody'} />
          <Select label="Desk lead" name="desk_lead_id" disabled={off('desk_lead_id')} options={leads} defaultValue={s.desk_lead_id} blank={s.desk_lead_id ? undefined : '—'} />
          <Select label="Mode" name="mode" disabled={off('mode')} options={ENUMS.mode} defaultValue={s.mode} blank="—" />
        </div>
      </fieldset>
      <fieldset>
        <legend>Cargo and transport</legend>
        <div className="form-grid">
          <Field label="BL / AWB number" name="bl_or_awb_no" disabled={off('bl_or_awb_no')} defaultValue={s.bl_or_awb_no} />
          <Field label="Shipping line / airline" name="shipping_line_or_airline" disabled={off('shipping_line_or_airline')} defaultValue={s.shipping_line_or_airline} />
          <Field label="Vessel / flight" name="vessel_or_flight" disabled={off('vessel_or_flight')} defaultValue={s.vessel_or_flight} />
          <Field label="Voyage" name="voyage" disabled={off('voyage')} defaultValue={s.voyage} />
          <Field label="Port of loading" name="port_of_loading" disabled={off('port_of_loading')} defaultValue={s.port_of_loading} />
          <Field label="Port of discharge" name="port_of_discharge" disabled={off('port_of_discharge')} defaultValue={s.port_of_discharge} />
          <Field label="ETA" name="eta" disabled={off('eta')} type="date" defaultValue={s.eta} />
          <Field label="ATA (actual arrival)" name="ata" disabled={off('ata')} type="date" defaultValue={s.ata} />
          <Field label="Cargo description" name="cargo_description" disabled={off('cargo_description')} defaultValue={s.cargo_description} />
          <Field label="HS codes" name="hs_codes" disabled={off('hs_codes')} defaultValue={s.hs_codes.join(', ')} />
          <Field label="Packages" name="packages" disabled={off('packages')} type="number" min="0" defaultValue={s.packages} />
          <Field label="Weight (kg)" name="weight_kg" disabled={off('weight_kg')} type="number" min="0" defaultValue={s.weight_kg} />
          <Field label="CIF value (GHS)" name="cif_value" disabled={off('cif_value')} type="number" min="0" defaultValue={s.cif_value} hint="For the cash flow forecast" />
          <Field label="Shipper" name="shipper" disabled={off('shipper')} defaultValue={s.shipper} />
          <Field label="Containers, if numbers are not known" name="container_spec" disabled={off('container_spec')} defaultValue={s.container_spec} placeholder="2 x 40, 1 x 20" />
          <Field label="Free days" name="free_days" disabled={off('free_days')} type="number" min="0" defaultValue={s.free_days} hint="Empty: the customer’s or the standard" />
          <Select label="Customs regime" name="regime" disabled={off('regime')} options={regime && !regimes.includes(regime) ? [regime, ...regimes] : regimes} defaultValue={regime} blank={regime ? undefined : '—'} />
          <Field label="Pre-alert received" name="pre_alert_on" disabled={off('pre_alert_on')} type="date" defaultValue={s.pre_alert_on} />
          <Field label="File opened" name="opened_on" disabled={off('opened_on')} type="date" defaultValue={s.opened_on} />
          <Field label="ETD" name="etd" disabled={off('etd')} type="date" defaultValue={s.etd} />
        </div>
        {delay('delay_cargo')}
      </fieldset>
      <fieldset>
        <legend>Permits and exemptions</legend>
        <div className="form-grid">
          <PermitDates key={JSON.stringify([s.permits, s.permit_agencies, s.permits_applied_on, s.permits_approved_on])} start={permitsOf(s)} applied={s.permits_applied_on} disabled={off('permits')}>
            <Field label="Permits applied" name="permits_applied_on" disabled={off('permits_applied_on')} type="date" defaultValue={s.permits_applied_on} />
            <Field label="Permits approved" name="permits_approved_on" disabled={off('permits_approved_on')} type="date" defaultValue={s.permits_approved_on} />
            <Select label="Permit status" name="permit_status" disabled={off('permit_status')} options={PERMIT_STATUSES} defaultValue={s.permit_status} blank="—" />
          </PermitDates>
          <Field label="Exemption applied" name="exemption_applied_on" disabled={off('exemption_applied_on')} type="date" defaultValue={s.exemption_applied_on} />
          <Field label="Exemption approved" name="exemption_approved_on" disabled={off('exemption_approved_on')} type="date" defaultValue={s.exemption_approved_on} />
          <Select label="Exemption status" name="exemption_status" disabled={off('exemption_status')} options={PERMIT_STATUSES} defaultValue={s.exemption_status} blank="—" />
        </div>
        {delay('delay_permits')}
      </fieldset>
      <fieldset>
        <legend>Customs and duty</legend>
        <div className="form-grid">
          <Field label="Declaration / BOE no. (ICUMS)" name="declaration_no" disabled={off('declaration_no')} defaultValue={s.declaration_no} />
          <Field label="BOE submitted" name="boe_submitted_on" disabled={off('boe_submitted_on')} type="date" defaultValue={s.boe_submitted_on} />
          <Field label="BOE assessed" name="boe_assessed_on" disabled={off('boe_assessed_on')} type="date" defaultValue={s.boe_assessed_on} />
          <Select label="BOE status" name="boe_status" disabled={off('boe_status')} options={BOE_STATUSES} defaultValue={s.boe_status} blank="—" />
          <Field label="Duty paid" name="duty_paid_on" disabled={off('duty_paid_on')} type="date" defaultValue={s.duty_paid_on} />
          <Field label="On the UCL since" name="ucl_on" disabled={off('ucl_on')} type="date" defaultValue={s.ucl_on} />
          <Field label="Cleared from the UCL" name="ucl_cleared_on" disabled={off('ucl_cleared_on')} type="date" defaultValue={s.ucl_cleared_on} />
        </div>
        {delay('delay_customs')}
      </fieldset>
      <fieldset>
        <legend>Shipping line and terminal payments</legend>
        <div className="pay-parts">
          <div className="stack">
            <h3>Shipping line</h3>
            <div className="form-grid small-boxes">
              <Field label="Payment requested" name="line_requested_on" disabled={off('line_requested_on')} type="date" defaultValue={s.line_requested_on} />
              <Field label="Payment done" name="line_paid_on" disabled={off('line_paid_on')} type="date" defaultValue={s.line_paid_on} />
              <Field label="DO requested" name="do_requested_on" disabled={off('do_requested_on')} type="date" defaultValue={s.do_requested_on} />
              <Field label="DO number" name="do_no" disabled={off('do_no')} defaultValue={s.do_no} />
              <Field label="DO valid until" name="do_valid_until" disabled={off('do_valid_until')} type="date" defaultValue={s.do_valid_until} />
            </div>
            {delay('delay_line', 'Remarks / reason for delay')}
          </div>
          <div className="stack">
            <h3>Terminal</h3>
            <div className="form-grid small-boxes">
              <Field label="Charges requested" name="terminal_requested_on" disabled={off('terminal_requested_on')} type="date" defaultValue={s.terminal_requested_on} />
              <Field label="Charges paid" name="terminal_paid_on" disabled={off('terminal_paid_on')} type="date" defaultValue={s.terminal_paid_on} />
            </div>
            {delay('delay_terminal', 'Remarks / reason for delay')}
          </div>
        </div>
        <p className="small muted gap-top">A payment request to the shipping line or the terminal, under Money, fills these dates by itself when it is sent and when it is paid.</p>
      </fieldset>
      <fieldset>
        <legend>Trucks and clearance</legend>
        <div className="form-grid">
          <Field label="Trucks requested" name="trucks_requested_on" disabled={off('trucks_requested_on')} type="date" defaultValue={s.trucks_requested_on} />
          <Field label="Trucks received" name="trucks_received_on" disabled={off('trucks_received_on')} type="date" defaultValue={s.trucks_received_on} />
          <Field label="Truck delay (days)" name="truck_delay_days" disabled={off('truck_delay_days')} type="number" min="0" defaultValue={s.truck_delay_days} />
          <Field label="Customs cleared" name="cleared_on" disabled={off('cleared_on')} type="date" defaultValue={s.cleared_on} />
          {(['delivered_at', 'invoiced_at', 'closed_at'] as const).map((k) => <span key={k} className="contents"><input type="hidden" name={`was_${k}`} value={toInputDate(s[k])} /><Field label={k === 'delivered_at' ? 'Delivered' : k === 'invoiced_at' ? 'Invoiced' : 'File closed'} name={k} disabled={off(k)} type="date" defaultValue={toInputDate(s[k])} /></span>)}
          <Field label="Invoice sent" name="invoice_sent_on" disabled={off('invoice_sent_on')} type="date" defaultValue={s.invoice_sent_on} />
        </div>
        <div className="form-grid gap-top">
          <Field label="Operation date" name="operation_date" disabled={off('operation_date')} type="date" defaultValue={s.operation_date} hint={done ? `Counted in ${monthName(done)}. Empty: the day it was cleared` : 'Not cleared yet: this file moves to the next month by itself'} />
        </div>
        {delay('delay_clearance')}
        {mine && <p className="small muted gap-top">Filling a date completes its step and moves the file to the right stage by itself. When you change one of those dates, say why below.</p>}
        {mine && <div className="form-grid gap-top"><Evidence folder={s.id} watch={MOVES} /></div>}
      </fieldset>
      <fieldset>
        <legend>Money</legend>
        <div className="form-grid">
          <input type="hidden" name="was_currency" value={s.currency} /><input type="hidden" name="was_rate" value={s.fx_rate} />
          <CurrencyRate currency={s.currency} rate={s.fx_rate} rates={ratesOf(settings)} disabled={off('currency')} />
          <Field label="Quoted to customer" name="quoted_amount" disabled={off('quoted_amount')} type="number" defaultValue={s.quoted_amount} hint={asked ? `${describe(asked).to} waits for approval` : file.unpriced ? `${file.unpriced}: a discount cannot be checked` : s.price_manual ? 'Typed by hand. Clear it to use the price list' : s.quoted_amount ? 'From the customer’s price list' : undefined} />
          <Field label="Estimated cost" name="estimated_cost" disabled={off('estimated_cost')} type="number" defaultValue={s.estimated_cost} hint="Our own costs. The costs booked under Payments & money take its place in the margin" />
        </div>
        <dl className="kv gap-top">
          <dt>Our costs booked</dt><dd>{money(s.actual_cost, s.currency)} <span className="xs muted">from the cost lines, without the outlay</span></dd>
          <dt>Invoiced</dt><dd>{money(s.invoiced_amount, s.currency)} <span className="xs muted">our fees and the disbursement fee, from the invoices, without VAT</span></dd>
          <dt>Margin</dt><dd>{money(s.margin, s.currency)}</dd>
        </dl>
        {delay('delay_money')}
      </fieldset>
      <fieldset>
        <legend>{s.register_status ? 'From the Excel register' : 'Shipment ID'}</legend>
        <div className="form-grid"><ShipmentId file={s.id} value={s.register_no} required={!!s.register_no} disabled={off('register_no')} /></div>
        {s.register_status && <><dl className="kv gap-top"><dt>Status there</dt><dd>{s.register_status}</dd></dl><Field label="Remarks" name="register_remarks" disabled={off('register_remarks')} type="textarea" defaultValue={s.register_remarks} /></>}
      </fieldset>
      <div className="row between save-bar">
        {late ? <SubmitButton className="btn pri">Save file details</SubmitButton> : <span className="small muted">Your role can read this page but not change it.</span>}
        <span className="xs muted">Opened {fmtDateTime(s.created_at)}{s.created_by ? ` by ${names.get(s.created_by) ?? 'someone'}` : ''} · last change {fmtDateTime(s.updated_at)}{s.delivered_at ? ` · delivered ${fmtDateTime(s.delivered_at)}` : ''}{s.closed_at ? ` · closed ${fmtDateTime(s.closed_at)}` : ''}</span>
      </div>
    </form>
  </div>);
}
