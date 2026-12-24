import { ENUMS } from '@/lib/constants';
import { Check, Field, Select } from '@/components/form';
import type { Tables } from '@/lib/database.types';

export function CustomerFields({ c }: { c?: Tables<'customers'> }) {
  return (
    <div className="form-grid">
      <Field label="Name" name="name" defaultValue={c?.name} required />
      <Field label="TIN" name="tin" defaultValue={c?.tin} />
      <Field label="Contact person" name="contact_person" defaultValue={c?.contact_person} />
      <Field label="Phone" name="phone" type="tel" defaultValue={c?.phone} />
      <Field label="Email" name="email" type="email" defaultValue={c?.email} />
      <Field label="Address" name="address" defaultValue={c?.address} />
      <Field label="Credit terms (days)" name="credit_terms_days" type="number" min="0" defaultValue={c?.credit_terms_days ?? 0} />
      <Select label="Risk" name="risk_rating" options={ENUMS.risk} defaultValue={c?.risk_rating ?? 'Low'} />
      <Field label="Free days at destination" name="free_days" type="number" min="0" defaultValue={c?.free_days} hint="Empty: the standard" />
      <Check label="Prepayment required" name="prepayment_required" defaultChecked={c?.prepayment_required} />
      <Field label="Names on their documents" name="aliases" type="textarea" defaultValue={c?.aliases.join('\n')} hint="One per line. Learned from the folders you drop; used to recognise the customer" wide />
      <Field label="Notes" name="notes" type="textarea" defaultValue={c?.notes} wide />
    </div>
  );
}
