import { regimeOf } from '@/lib/regime';
import { completedOn } from '@/lib/metrics';
import { monthName, shiftMonth } from '@/lib/monthly';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireMe } from '@/lib/auth';
import { isId, ok, loadStaff, loadSettings } from '@/lib/data';
import { canLead, canSeePrices, canWork, isManager } from '@/lib/roles';
import { STAGES, nextStage, stageNo } from '@/lib/constants';
import { fmtDate, fmtDateTime, money, relTime, toInputDateTime } from '@/lib/format';
import { advanceShipment, archiveShipment, updateNextAction } from '@/app/actions';
import { Field, Select, Popover, Back } from '@/components/form';
import { Icon } from '@/components/Icon';
import { Evidence } from '@/components/Evidence';
import { Tabs } from '@/components/Tabs';
import { PageHead, Pill, Voyage, one, type SP } from '@/components/ui';
import { loadFile, type FileData } from './data';
import { StepsTab } from './StepsTab';
import { ActivityTab } from './ActivityTab';
import { DetailsTab } from './DetailsTab';
import { ContainersTab } from './ContainersTab';
import { DocumentsTab } from './DocumentsTab';
import { MoneyTab } from './MoneyTab';
import { FieldTab } from './FieldTab';
import { IssuesTab } from './IssuesTab';
import { HistoryTab } from './HistoryTab';
import { SubmitButton } from '@/components/SubmitButton';

export const metadata = { title: 'Shipment file' };

const TABS = [
  { k: 'steps', label: 'Steps' },
  { k: 'details', label: 'File details' },
  { k: 'containers', label: 'Containers' },
  { k: 'documents', label: 'Documents' },
  { k: 'money', label: 'Payments & money' },
  { k: 'field', label: 'Transport & warehouse' },
  { k: 'issues', label: 'Exceptions' },
  { k: 'activity', label: 'Comments' },
  { k: 'history', label: 'History' },
];


export default async function ShipmentFilePage(props: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  const [params, searchParams] = await Promise.all([props.params, props.searchParams]);
  if (!isId(params.id)) notFound();
  const me = await requireMe();
  const f = await loadFile(params.id);
  if (!f.s) notFound();
  const file = f as FileData, role = me.profile.role, prices = canSeePrices(role);
  // A Field Clerk has no price tab; what is left there is their own cash.
  const tabs = prices ? TABS : TABS.filter((t) => t.k !== 'details').map((t) => (t.k === 'money' ? { ...t, label: 'My cash' } : t));
  const s = file.s;
  const [staff, settings] = ok(await Promise.all([loadStaff(), loadSettings()]));
  const names = new Map(staff.map((p) => [p.id, p.full_name]));
  const people = staff.filter((p) => p.active).map((p) => ({ value: p.id, label: p.full_name }));
  const tab = tabs.some((t) => t.k === one(searchParams.tab)) ? one(searchParams.tab)! : 'steps';
  const here = `/shipments/${s.id}?tab=${tab}`;
  const cust = s.customers as { id: string; name: string; risk_rating: string; prepayment_required: boolean; credit_terms_days: number } | null;
  const n = stageNo(s.status);
  const next = nextStage(s.status, s.service_type);
  const inPort = file.containers.filter((c) => !c.gated_out_at && c.free_time_end);
  const firstEnd = inPort.map((c) => c.free_days_left ?? 99).sort((a, b) => a - b)[0];
  const ft = (settings['thresholds.free_time'] as { amber_days?: number; red_days?: number } | undefined) ?? {};
  const openPays = file.pays.filter((p) => ['Draft', 'Submitted', 'Approved'].includes(p.status));
  const missingDocs = file.docs.filter((d) => d.status === 'Missing' || d.status === 'Rejected');
  const openExc = file.excs.filter((e) => !e.resolved_at);
  const leads = staff.filter((p) => p.id === s.desk_lead_id || (p.active && canLead(p.role))).map((p) => ({ value: p.id, label: `${p.full_name}${p.desk ? ` · ${p.desk}` : ''}` }));
  const done = completedOn(s), thisMonth = new Date().toISOString().slice(0, 7);
  const ctx = { me, file, names, people, leads, here, settings };

  return (
    <>
      <PageHead mono art={/export/i.test(s.service_type) ? 'vessel' : 'ship'} crumb={<><Link href="/shipments">Shipments</Link> / {s.service_type}</>} title={s.file_ref}
        sub={<div className="row">
            {cust && (prices ? <Link href={`/customers/${cust.id}`} className="strong">{cust.name}</Link> : <b>{cust.name}</b>)}
            <Pill cls={s.status === 'Closed' ? 'ok' : 'info'}>{n} · {s.status}</Pill>
            {s.mode && <Pill cls="mute">{s.mode}</Pill>}
            {cust && cust.risk_rating !== 'Low' && <Pill v={cust.risk_rating}>{cust.risk_rating} risk</Pill>}
            {cust?.prepayment_required && <Pill cls="warn">Prepayment required</Pill>}
            {s.regime && <Pill cls="info">{regimeOf(s)}</Pill>}
            {s.waiting_on && <Pill cls="warn">Waiting on {s.waiting_on.toLowerCase()}</Pill>}
            {s.archived && <Pill cls="bad">Archived</Pill>}
          </div>}
        actions={<>
          {next && canWork(role, 'open_file') && (
            <Popover label={<>Move to {next} <Icon name="right" size={18} /></>} title={`Move to ${next}`} cls="btn acc">
              {/* A new form for each status: a kept one would fall back to the first status in the list. */}
              <form key={s.status} action={advanceShipment} className="stack">
                <input type="hidden" name="id" value={s.id} /><Back to={here} />
                <Select label="Move to stage" name="status" options={STAGES.filter((x) => x !== s.status)} defaultValue={next} />
                <Evidence folder={s.id} needed />
                <SubmitButton className="btn acc">Save stage</SubmitButton>
              </form>
            </Popover>
          )}
          {isManager(me.profile.role) && !s.archived && (
            <Popover label="Archive" cls="btn">
              <form action={archiveShipment} className="stack">
                <input type="hidden" name="id" value={s.id} /><Back to="/shipments" />
                <p className="small">Archived files disappear from lists. The record and its history are kept.</p>
                <SubmitButton className="btn danger">Archive {s.file_ref}</SubmitButton>
              </form>
            </Popover>
          )}
        </>} />

      <section className="card pad stack lg">
        <Voyage status={s.status} reached={(st) => { const m = [...file.ms].reverse().find((x) => x.status_to === st); return m ? { date: fmtDate(m.changed_at), full: fmtDateTime(m.changed_at) } : null; }} />
        <dl className="facts">
          <div><dt>Officer · desk lead</dt><dd><span className={s.assigned_officer_id ? '' : 'late'}>{names.get(s.assigned_officer_id ?? '') ?? 'No officer'}</span> · <span className={s.desk_lead_id ? '' : 'late'}>{names.get(s.desk_lead_id ?? '') ?? 'No desk lead'}</span></dd></div>
          <div><dt>Free time</dt><dd className={firstEnd === undefined ? '' : firstEnd <= (ft.red_days ?? 3) ? 'bad' : firstEnd <= (ft.amber_days ?? 5) ? 'warn' : ''}>{firstEnd === undefined ? (file.containers.length ? 'All out of port' : 'No containers') : firstEnd < 0 ? `${-firstEnd} days on demurrage` : `${firstEnd} ${firstEnd === 1 ? 'day' : 'days'} left · ${inPort.length} in port`}</dd></div>
          {prices && <div><dt>Open payments</dt><dd>{openPays.length ? `${openPays.length} · ${openPays.map((p) => money(p.amount, p.currency)).join(' + ')}` : 'None'}</dd></div>}
          <div><dt>Operation month</dt><dd>{done ? monthName(done) : <>{monthName(thisMonth)} <span className="small muted">if cleared by then, else {monthName(shiftMonth(thisMonth, 1), false)}</span></>}</dd></div>
          <div><dt>Documents missing</dt><dd className={missingDocs.length ? 'bad' : ''}>{missingDocs.length ? missingDocs.map((d) => d.doc_type).join(', ') : 'None'}</dd></div>
          <div><dt>Open exceptions</dt><dd className={openExc.length ? 'bad' : ''}>{openExc.length || 'None'}</dd></div>
          {prices && <div><dt>Margin</dt><dd>{money(s.margin, s.currency)}</dd></div>}
        </dl>
      </section>

      <details className="card pad next" open={!s.next_action}>
        <summary><span className="next-line"><span className="muted">Next action</span><b>{s.next_action ?? 'Not set'}</b>
          <span className="small muted">{names.get(s.next_action_owner_id ?? '') ?? 'Nobody'}{s.next_action_due && <> · <span className={s.next_action_due < new Date().toISOString() ? 'late' : ''}>due {fmtDateTime(s.next_action_due)} ({relTime(s.next_action_due)})</span></>}{s.delay_reason && <> · delay: {s.delay_reason}</>}</span></span>
          {canWork(role, 'file') && <span className="btn sm write">Change</span>}</summary>
        {!prices && <p className="small muted">Record your work under Containers, Documents or Transport. The next action moves on by itself.</p>}
        {prices && <form action={updateNextAction} className="stack">
          <input type="hidden" name="id" value={s.id} /><Back to={here} />
          <div className="form-grid">
            <Field label="What happens next" name="next_action" defaultValue={s.next_action} wide hint={s.next_action_auto ? 'Set by the system from the next step. Type over it to take over' : 'Typed by hand. Clear it and save to let the system set it again'} />
            <Select label="Who" name="next_action_owner_id" options={people} defaultValue={s.next_action_owner_id} blank="Choose…" required />
            <Field label="By when" name="next_action_due" type="datetime-local" defaultValue={toInputDateTime(s.next_action_due)} required />
            <Field label="Delay reason (if late)" name="delay_reason" defaultValue={s.delay_reason} />
          </div>
          <div><SubmitButton className="btn pri">Save next action</SubmitButton></div>
        </form>}
      </details>

      <section className="card">
        <Tabs label="File sections" open={tab}>
          {tabs.map((t) => {
            const badge = t.k === 'containers' ? file.containers.length : t.k === 'documents' ? missingDocs.length : t.k === 'money' ? openPays.length : t.k === 'issues' ? openExc.length : t.k === 'activity' ? file.comments.length : 0;
            return <Link key={t.k} href={`/shipments/${s.id}?tab=${t.k}`} className={tab === t.k ? 'on' : ''} aria-current={tab === t.k ? 'page' : undefined}>{t.label}{badge ? <span className="pill mute">{badge}</span> : null}</Link>;
          })}
        </Tabs>
        <div className="pad stack lg">
          {tab === 'steps' && <StepsTab {...ctx} />}
          {tab === 'activity' && <ActivityTab {...ctx} />}
          {tab === 'details' && <DetailsTab {...ctx} />}
          {tab === 'containers' && <ContainersTab {...ctx} />}
          {tab === 'documents' && <DocumentsTab {...ctx} />}
          {tab === 'money' && <MoneyTab {...ctx} />}
          {tab === 'field' && <FieldTab {...ctx} />}
          {tab === 'issues' && <IssuesTab {...ctx} />}
          {tab === 'history' && <HistoryTab {...ctx} />}
        </div>
      </section>
    </>
  );
}
