import Link from 'next/link';
import { db } from '@/lib/supabase/server';
import { every, staffMap } from '@/lib/data';
import { canWrite } from '@/lib/roles';
import { count, exact, fmtDate } from '@/lib/format';
import { commercial, loadQuotations } from '@/lib/quotation/data';
import { daysBetween, due, expired, inDays, nextStep, type Quotation } from '@/lib/quotation/parts';
import { x } from '@/lib/cells';
import { Empty, Fig, PageHead, one, type SP } from '@/components/ui';
import { Table } from '@/components/Table';
import { FollowUp } from '../FollowUp';
import { Locked, NewButton, QuoteStatus, Team } from '../parts';

export const metadata = { title: 'Quotation tracker' };
const PAGE = '/commercial/tracker';

/** Every quotation in time: asked, sent, followed up, answered. */
export default async function Tracker(props: { searchParams: Promise<SP> }) {
  const sp = await props.searchParams, { me, may } = await commercial();
  if (!may) return <Locked title="Quotation tracker" />;
  const [all, names, calls] = await Promise.all([loadQuotations(), staffMap(), every((a, b) => db().from('quotation_followups').select('quotation_id, done_on, how, note').eq('archived', false).order('done_on', { ascending: false }).order('created_at', { ascending: false }).order('id').range(a, b))]);
  const today = inDays(0), last = new Map<string, (typeof calls)[number]>(), times = new Map<string, number>();
  for (const c of calls) { if (!last.has(c.quotation_id)) last.set(c.quotation_id, c); times.set(c.quotation_id, (times.get(c.quotation_id) ?? 0) + 1); }
  const SHOW: Record<string, { t: string; of: (q: Quotation) => boolean }> = {
    all: { t: 'All', of: () => true }, due: { t: 'Follow up now', of: (q) => due(q, today) }, draft: { t: 'To send', of: (q) => q.status === 'Draft' }, waiting: { t: 'Waiting for an answer', of: (q) => q.status === 'Sent' },
    accepted: { t: 'Accepted', of: (q) => q.status === 'Accepted' }, declined: { t: 'Declined', of: (q) => q.status === 'Declined' } };
  const show = Object.hasOwn(SHOW, one(sp.show) ?? '') ? one(sp.show)! : 'all', n = (k: string) => all.filter(SHOW[k]!.of).length, to = (k: string) => (k === 'all' ? PAGE : `${PAGE}?show=${k}`);
  // What needs somebody first: late follow-ups, then drafts, then the rest by date; the answered ones last.
  const rank = (q: Quotation) => (q.status === 'Sent' ? q.follow_up_on ?? today : q.status === 'Draft' ? q.requested_on : `9${9999 - Number((q.decided_on ?? '0').slice(0, 4))}`);
  const list = all.filter(SHOW[show]!.of).sort((a, b) => rank(a).localeCompare(rank(b)) || (b.decided_on ?? '').localeCompare(a.decided_on ?? '') || a.quote_no.localeCompare(b.quote_no));
  const old = all.filter((q) => expired(q, today)).length, late = n('due');
  return (
    <>
      <PageHead art="clock" title="Quotation tracker" sub="When each quotation was requested, when it was sent, what the client answered, and who to follow up." actions={<><NewButton /><Team back={PAGE} /></>}>
        <div className="figs"><Fig v={late} n={<><b>Follow up now</b><br />Today or late</>} href={to('due')} bad={late > 0} /><Fig v={n('draft')} n={<><b>To send</b><br />Still a draft</>} href={to('draft')} />
          <Fig v={n('waiting')} n={<><b>Waiting for an answer</b><br />{old ? `${old} past “valid until”` : 'None out of date'}</>} href={to('waiting')} /><Fig v={n('accepted')} n={<b>Accepted</b>} href={to('accepted')} /><Fig v={n('declined')} n={<b>Declined</b>} href={to('declined')} /></div>
      </PageHead>
      <section className="card"><div className="sec-head"><h2>{SHOW[show]!.t}</h2><nav className="seg no-print" aria-label="Which quotations">{Object.entries(SHOW).map(([k, v]) => <Link key={k} href={to(k)} className={show === k ? 'on' : ''} aria-current={show === k ? 'true' : undefined}>{v.t}</Link>)}</nav></div>
        {!list.length ? <Empty icon="done">{all.length ? 'Nothing here.' : 'No quotations yet.'}</Empty> : <Table excel="Quotation tracker">
          <thead><tr><th>Quotation</th><th>Client</th><th>Status · answer</th><th>Requested</th><th>Sent</th><th>Next step</th><th>Last follow-up</th></tr></thead>
          <tbody>{list.map((q) => { const s = nextStep(q, today), c = last.get(q.id), took = q.sent_on ? daysBetween(q.requested_on, q.sent_on) : null; return (
            <tr key={q.id} className="hover"><td {...x(q.quote_no, { Amount: q.price_total, Currency: q.currency })}><Link className="go mono" href={`/commercial/quotations/${q.id}`}>{q.quote_no}</Link><div className="xs muted">{q.price_total ? exact(q.price_total, q.currency) : 'No price yet'}</div></td>
              <td className="wrap" {...x(q.client, { Officer: q.officer_id ? names.get(q.officer_id) : null, Phone: q.phone, Email: q.email })}>{q.client}{(q.contact || q.phone) && <div className="xs muted">{[q.contact, q.phone].filter(Boolean).join(' · ')}</div>}</td><td {...x(expired(q, today) ? 'Expired' : q.status, { 'Answered on': q.decided_on, Reason: q.decided_note })}><QuoteStatus q={q} today={today} />{q.decided_on && <div className="xs muted" style={{ maxWidth: 150, whiteSpace: 'normal' }}>{fmtDate(q.decided_on)}{q.decided_note && ` · ${q.decided_note}`}</div>}</td>
              <td {...x(q.requested_on)}>{fmtDate(q.requested_on)}</td><td {...x(q.sent_on, { 'Days to send': took, 'Valid until': q.valid_until })}>{fmtDate(q.sent_on)}{took != null && <div className="xs muted">{took ? `after ${count(took, 'day')}` : 'same day'}</div>}</td>
              <td {...x(s.text, { 'Follow up on': q.follow_up_on })}><span className={s.cls === 'bad' ? 'late' : s.cls === 'warn' ? 'strong' : ''}>{s.text}</span>{q.follow_up_on && <div className="xs muted">{fmtDate(q.follow_up_on)}</div>}{q.status === 'Sent' && canWrite(me.role) && <FollowUp id={q.id} no={q.quote_no} back={to(show)} today={today} />}</td>
              <td className="wrap" {...x(c?.done_on, { Contacts: times.get(q.id) ?? 0, 'What the client said': c?.note })}>{c ? <>{fmtDate(c.done_on)} · {c.how}<div className="xs muted">{c.note.length > 90 ? `${c.note.slice(0, 90)}…` : c.note}</div></> : '—'}</td></tr>); })}</tbody>
        </Table>}</section>
    </>
  );
}
