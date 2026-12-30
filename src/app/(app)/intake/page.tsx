import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireMe } from '@/lib/auth';
import { db } from '@/lib/supabase/server';
import { every, isId, loadStaff, ok } from '@/lib/data';
import { canFill, canLead, canSeePrices, canWork } from '@/lib/roles';
import { PageHead, one, type SP } from '@/components/ui';
import { Intake } from './Intake';
import { LOCKABLE } from './fields';

export const metadata = { title: 'Drop a folder' };

export default async function IntakePage(props: { searchParams: Promise<SP> }) {
  const searchParams = await props.searchParams;
  const me = await requireMe();
  const role = me.profile.role, sb = db(), hide = !canSeePrices(role);
  if (!canWork(role, 'drop')) redirect('/shipments');
  const id = one(searchParams.file) ?? '';
  const [customers, staff, { data: fixed }] = ok(await Promise.all([
    every((a, b) => (hide ? sb.rpc('field_customers').select('id, name, aliases') : sb.from('customers').select('id, name, aliases')).eq('archived', false).order('name').order('id').range(a, b)), loadStaff(),
    isId(id) ? (hide ? sb.rpc('field_files', { p_id: id }).select('id, file_ref') : sb.from('shipments').select('id, file_ref').eq('id', id)).maybeSingle() : Promise.resolve({ data: null }),
  ]));
  return (
    <>
      <PageHead art="folder" title={fixed ? `Drop papers for ${fixed.file_ref}` : 'Drop a folder'} crumb={fixed && <Link href={`/shipments/${fixed.id}?tab=documents`}>{fixed.file_ref}</Link>}
        sub={fixed ? 'The system reads them and fills in what the file is missing.' : 'The system sorts the papers by shipment, reads them and fills in the files. You check and save.'} />
      <Intake customers={customers} staff={staff.filter((s) => s.active).map((s) => ({ value: s.id, label: s.full_name }))} leads={staff.filter((s) => s.active && canLead(s.role)).map((s) => ({ value: s.id, label: s.full_name, desk: s.role === 'Desk Lead' ? s.desk : null }))} me={me.profile.id} fixed={fixed ?? undefined}
        canPay={canWork(role, 'payments')} locked={LOCKABLE.filter((k) => !canFill(role, k))} />
    </>
  );
}
