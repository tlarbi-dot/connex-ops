import { PermitNames } from '@/components/Permits';
import { CurrencyRate } from '@/components/CurrencyRate';
import { ratesOf } from '@/lib/metrics';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireMe } from '@/lib/auth';
import { canLead, canWork } from '@/lib/roles';
import { formDefaults, loadSettings, ok, loadCustomers, loadStaff } from '@/lib/data';
import { createShipment } from '@/app/actions';
import { ENUMS } from '@/lib/constants';
import { Field, Select } from '@/components/form';
import { ShipmentId } from '@/components/ShipmentId';
import { BlCheck } from '@/components/BlCheck';
import { SubmitButton } from '@/components/SubmitButton';
import { PageHead } from '@/components/ui';

export const metadata = { title: 'Open new file' };

export default async function NewShipmentPage() {
  const me = await requireMe();
  if (!canWork(me.profile.role, 'open_file')) redirect('/shipments');
  const [customers, staff, settings] = ok(await Promise.all([loadCustomers(), loadStaff(), loadSettings()]));
  const start = formDefaults(settings);
  const people = staff.filter((s) => s.active).map((s) => ({ value: s.id, label: `${s.full_name}${s.desk ? ` · ${s.desk}` : ''}` }));
  const leads = staff.filter((s) => s.active && canLead(s.role)).map((s) => ({ value: s.id, label: `${s.full_name} · ${s.desk ?? s.role}` }));
  return (
    <>
      <PageHead art="files" title="Open new file" crumb={<Link href="/shipments">Shipments</Link>} sub="The file number (CNX-IMP-2026-0001 and so on) is given by the system when you save."
        actions={<><Link href="/intake" className="btn">Have the papers? Drop them instead</Link><Link href="/shipments" className="btn">Cancel</Link></>} />
      {customers.length === 0 && <div className="callout orange">No customers yet. <Link href="/customers">Add a customer</Link> first.</div>}
      <form action={createShipment} className="stack lg">
        <fieldset className="card pad">
          <legend>Customer and service</legend>
          <div className="form-grid">
            <ShipmentId required />
            <Select label="Customer" name="customer_id" options={customers.map((c) => ({ value: c.id, label: c.name }))} blank="Choose…" required />
            <Select label="Service" name="service_type" options={ENUMS.service} blank="Choose…" required />
            <Select label="Mode" name="mode" options={ENUMS.mode} defaultValue="Sea" blank="—" />
            <Select label="Customs regime" name="regime" options={start.regimes} blank="Same as service" />
            <Select label="Assigned officer" name="assigned_officer_id" options={people} defaultValue={me.profile.id} blank="Choose…" required />
            <Select label="Desk lead" name="desk_lead_id" options={leads} defaultValue={leads.length === 1 ? leads[0]!.value : undefined} blank="Choose…" required />
          </div>
        </fieldset>
        <fieldset className="card pad">
          <legend>Cargo and transport</legend>
          <div className="form-grid">
            <BlCheck />
            <Field label="Shipping line / airline" name="shipping_line_or_airline" />
            <Field label="Vessel / flight" name="vessel_or_flight" />
            <Field label="Voyage" name="voyage" />
            <Field label="Port of loading" name="port_of_loading" />
            <Field label="Port of discharge" name="port_of_discharge" defaultValue={start.port} />
            <Field label="ETD" name="etd" type="date" />
            <Field label="ETA" name="eta" type="date" />
            <Field label="Pre-alert received" name="pre_alert_on" type="date" defaultValue={new Date().toISOString().slice(0, 10)} />
            <Field label="Shipper" name="shipper" />
            <Field label="Containers" name="container_spec" placeholder="2 x 40, 1 x 20" hint="Until you have the container numbers" />
            <PermitNames />
            <Field label="Cargo description" name="cargo_description" />
            <Field label="HS codes" name="hs_codes" placeholder="e.g. 2309.90, 3004.90" />
            <Field label="Packages" name="packages" type="number" min="0" />
            <Field label="Weight (kg)" name="weight_kg" type="number" min="0" />
          </div>
        </fieldset>
        <fieldset className="card pad">
          <legend>Money and first action</legend>
          <div className="form-grid">
            <CurrencyRate currency={start.currency} rates={ratesOf(settings)} />
            <Field label="Quoted to customer" name="quoted_amount" type="number" min="0" hint="Leave empty to use the customer’s price list" />
            <Field label="Estimated cost" name="estimated_cost" type="number" min="0" />
            <Field label="Next action" name="next_action" placeholder="Leave empty: the system sets it" />
            <Field label="Next action due" name="next_action_due" type="datetime-local" />
          </div>
        </fieldset>
        <div className="row save-bar"><SubmitButton className="btn acc">Open file</SubmitButton><Link href="/shipments" className="btn">Cancel</Link></div>
      </form>
    </>
  );
}
