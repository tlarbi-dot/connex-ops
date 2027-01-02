import Link from 'next/link';
import { ratesOf } from '@/lib/metrics';
import { canWrite } from '@/lib/roles';
import { commercial, formLists, lastTerms } from '@/lib/quotation/data';
import { inDays } from '@/lib/quotation/parts';
import { QuoteForm } from '@/components/QuoteForm';
import { Empty, PageHead } from '@/components/ui';
import { saveQuotation } from '../../actions';
import { Locked } from '../../parts';

export const metadata = { title: 'New quotation' };

export default async function NewQuotation() {
  const { me, settings, may } = await commercial();
  if (!may) return <Locked title="New quotation" />;
  const head = <PageHead art="invoice" title="New quotation" crumb={<Link href="/commercial/quotations">All quotations</Link>} sub="Fill in what you know and save. It stays a draft until you mark it as sent." />;
  if (!canWrite(me.role)) return <>{head}<section className="card"><Empty icon="lock">Your role can view but not change.</Empty></section></>;
  const [lists, terms] = await Promise.all([formLists(me.id), lastTerms()]);
  return <>{head}<QuoteForm action={saveQuotation} rates={ratesOf(settings)} {...lists} back="/commercial/quotations/new"
    q={{ client: '', contact: null, email: null, phone: null, officer_id: me.id, requested_on: inDays(0), valid_until: inDays(14), service: null, route_from: null, route_to: null, incoterm: null, cargo: null, volume: null, currency: 'GHS', fx_rate: 1, tax_pct: 0, lines: [], terms, notes: null }} /></>;
}
