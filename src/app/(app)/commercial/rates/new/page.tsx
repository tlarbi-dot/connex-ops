import Link from 'next/link';
import { notFound } from 'next/navigation';
import { db } from '@/lib/supabase/server';
import { isId, ok } from '@/lib/data';
import { canWrite } from '@/lib/roles';
import { commercial, loadSuppliers } from '@/lib/quotation/data';
import { inDays } from '@/lib/quotation/parts';
import { RateForm } from '@/components/RateForm';
import { Empty, PageHead, one, type SP } from '@/components/ui';
import { saveRate } from '../../actions';
import { about, Locked } from '../../parts';

export const metadata = { title: 'Supplier rate' };

/** A supplier that was asked for a rate on a quotation. */
export default async function NewRate(props: { searchParams: Promise<SP> }) {
  const id = one((await props.searchParams).q) ?? '', { me, may } = await commercial();
  if (!may) return <Locked title="Supplier rate" />;
  const q = isId(id) ? ok(await db().from('quotations').select('id, quote_no, client, incoterm').eq('id', id).eq('archived', false).maybeSingle()).data : null;
  if (!q) notFound();
  const head = <PageHead art="invoice" title="Rate from a supplier" crumb={<Link href={`/commercial/quotations/${id}`}>{q.quote_no} · {q.client}</Link>} sub="Write down who you asked. When they answer, add what they charge." />;
  if (!canWrite(me.role)) return <>{head}<section className="card"><Empty icon="lock">Your role can view but not change.</Empty></section></>;
  const today = inDays(0);
  return <>{head}<RateForm action={saveRate} suppliers={(await loadSuppliers()).map((s) => ({ name: s.name, about: about(s) }))} today={today} back={`/commercial/rates/new?q=${id}`}
    r={{ quotation_id: id, supplier: '', status: 'Waiting', asked_on: today, received_on: null, valid_until: null, incoterm: q.incoterm, transit: null, currency: 'USD', lines: [], notes: null }} /></>;
}
