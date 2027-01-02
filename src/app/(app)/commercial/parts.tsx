import Link from 'next/link';
import { loadStaff } from '@/lib/data';
import { commercialPeople, canSeePrices, canSetLimits } from '@/lib/roles';
import { count } from '@/lib/format';
import { expired, quotePath, type Quotation } from '@/lib/quotation/parts';
import { commercial } from '@/lib/quotation/data';
import { updateCommercialAccess } from '@/app/actions';
import { Back, Popover } from '@/components/form';
import { Icon } from '@/components/Icon';
import { SubmitButton } from '@/components/SubmitButton';
import { Empty, PageHead, Pill } from '@/components/ui';

export const Locked = ({ title }: { title: string }) => <><PageHead art="invoice" title={title} /><section className="card"><Empty icon="lock">This page is only for the commercial team. The Managing Director chooses who is in it.</Empty></section></>;

/** For the Managing Director: who else may open the Commercial pages. */
export async function Team({ back }: { back: string }) {
  const { me, settings } = await commercial();
  if (!canSetLimits(me.role)) return null;
  const others = (await loadStaff()).filter((p) => p.active && p.role !== 'Managing Director' && canSeePrices(p.role)), ids = commercialPeople(settings), team = others.filter((p) => ids.includes(p.id));
  return (
    <Popover label={<><Icon name="lock" size={18} /> {team.length ? `You and ${count(team.length, 'other')}` : 'Only you'}</>} title="The commercial team" cls="btn">
      <form action={updateCommercialAccess} className="stack"><Back to={back} /><p className="small">You always can. Tick a person to let them in; take the tick away to stop it. They see every quotation with its cost and profit, and can make new ones. A Viewer can only look.</p>
        {others.length ? <div className="stack xs-gap">{others.map((p) => <label key={p.id} className="row"><input type="checkbox" name="people" value={p.id} defaultChecked={team.includes(p)} />{p.full_name} <span className="xs muted">{p.role}</span></label>)}</div> : <p className="small muted">There is nobody else to choose yet.</p>}
        <SubmitButton className="btn acc">Save</SubmitButton></form></Popover>);
}
/** Where a supplier is and how to reach them, on one line. */
export const about = (s: { country: string | null; contact: string | null; email: string | null; phone: string | null }) => [s.country, s.contact, s.phone, s.email].filter(Boolean).join(' · ');
export const QuoteStatus = ({ q, today }: { q: Quotation; today: string }) => <Pill v={expired(q, today) ? 'Expired' : q.status} />;
export const PdfButtons = ({ q, small }: { q: Pick<Quotation, 'id' | 'quote_no' | 'price_total'>; small?: boolean }) => q.price_total <= 0 ? null : <>
  <a className={`btn ${small ? 'sm' : 'acc'}`} href={quotePath(q.id, 'download')} aria-label={`Download ${q.quote_no}`}><Icon name="download" size={small ? 16 : 18} />{small ? 'PDF' : 'Download PDF'}</a>
  {!small && <a className="btn" href={quotePath(q.id, 'print')} target="_blank" rel="noreferrer"><Icon name="file" size={18} />Print</a>}</>;
export const NewButton = () => <Link href="/commercial/quotations/new" className="btn acc write"><Icon name="plus" size={18} />New quotation</Link>;
