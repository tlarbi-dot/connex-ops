import Link from 'next/link';
import { requireMe } from '@/lib/auth';
import { loadFacts, loadSettings, loadSteps } from '@/lib/data';
import { canFill, canWork, canWrite } from '@/lib/roles';
import { STAGES, nextStage, stepMoves } from '@/lib/constants';
import { boardFiles } from '@/lib/filters';
import { evaluate, targets } from '@/lib/sla';
import { relTime } from '@/lib/format';
import { advanceShipment, stepAction } from '@/app/actions';
import { Icon } from '@/components/Icon';
import { AutoRefresh } from '@/components/AutoRefresh';
import { Evidence } from '@/components/Evidence';
import { Flags } from '@/components/Flags';
import { Back, Field, Popover } from '@/components/form';
import { PageHead, Avatar, one, type SP } from '@/components/ui';
import { SubmitButton } from '@/components/SubmitButton';

export const metadata = { title: 'Status board' };
const MAX = 40;

export default async function BoardPage(props: { searchParams: Promise<SP> }) {
  const searchParams = await props.searchParams;
  const me = await requireMe();
  const customer = one(searchParams.customer) ?? '', late = one(searchParams.late) === '1', mine = one(searchParams.mine) === '1';
  const [all, settings, steps] = await Promise.all([loadFacts(), loadSettings(), loadSteps()]);
  const cfg = targets(settings), step = new Map(steps.map((s) => [s.key, s]));
  const open = all.filter((s) => s.status !== 'Closed');
  const rows = boardFiles(all, { customer, late, mine }, cfg, me.profile.id);
  const customers = [...new Map(open.map((s) => [s.customer_id, s.customer_name]))].sort((a, b) => a[1].localeCompare(b[1]));
  const today = new Date().toISOString().slice(0, 10);
  const here = `/board?${new URLSearchParams({ ...(customer && { customer }), ...(late && { late: '1' }), ...(mine && { mine: '1' }) })}`;
  return (
    <>
      <AutoRefresh />
      <PageHead art="board" title="Status board" sub="Open files by stage, most urgent on top."
        actions={<a className="btn" href={`/shipments/export?${new URLSearchParams({ view: 'board', ...(customer && { customer }), ...(late && { late: '1' }), ...(mine && { mine: '1' }) })}`}><Icon name="download" size={18} /> Excel</a>} />
      <form className="filters own" action="/board">
          <select name="customer" defaultValue={customer} className="input" aria-label="Customer"><option value="">All customers</option>{customers.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select>
          <label className="row"><input type="checkbox" name="late" value="1" defaultChecked={late} />Only late</label>
          <label className="row"><input type="checkbox" name="mine" value="1" defaultChecked={mine} />My files</label>
          <button className="btn">Show</button>
        </form>
      <div className="lanes-wrap" tabIndex={0} role="region" aria-label="Stages, scroll sideways"><div className="lanes">
        {STAGES.slice(0, -1).map((st, i) => {
          const list = rows.filter((r) => r.status === st);
          return (
            <section key={st} className={`lane ${list.length ? '' : 'quiet'}`}>
              <div className="row between nowrap"><h3>{i + 1}. {st}</h3><span className="pill mute">{list.length}</span></div>
              {list.slice(0, MAX).map((o) => {
                const next = nextStage(st, o.service_type)!, w = step.get(o.next_step ?? ''), flags = evaluate(o, cfg);
                return (
                  <article key={o.id} className={`kcard ${flags[0]?.severity === 'bad' ? 'is-late' : ''}`}>
                    <div className="row between nowrap"><Link className="mono" href={`/shipments/${o.id}`}>{o.file_ref}</Link>{o.assigned_officer_name && <Avatar name={o.assigned_officer_name} size={24} />}</div>
                    <span className="small">{o.customer_name}{o.teu > 0 && <span className="muted"> · {o.teu} TEU</span>}</span>
                    {flags.length > 0 && <Flags flags={flags} max={2} />}
                    {o.next_action && <span className="xs">{o.next_action}{o.next_action_due && <span className={Date.parse(o.next_action_due) < Date.now() ? 'late' : 'muted'}> · {relTime(o.next_action_due)}</span>}</span>}
                    {canWrite(me.profile.role) && <div className="row">
                      {w && canFill(me.profile.role, w.date_column) && <Popover label={<><Icon name="check" size={16} />{w.label}</>} title={w.label} cls="btn sm pri"><form action={stepAction} className="stack"><input type="hidden" name="id" value={o.id} /><input type="hidden" name="step" value={w.key} /><input type="hidden" name="do" value="done" /><Back to={here} />
                        <p className="small">{o.file_ref} · {o.customer_name}</p><Field label={`${w.label} on`} name="date" type="date" defaultValue={today} required /><Evidence folder={o.id} needed={stepMoves(w, o)} placeholder={`e.g. ${w.label}, reference number`} /><SubmitButton className="btn acc">Done</SubmitButton></form></Popover>}
                      {canWork(me.profile.role, 'open_file') && <Popover label={`Move to ${next}`}><form action={advanceShipment} className="stack"><input type="hidden" name="id" value={o.id} /><input type="hidden" name="status" value={next} /><Back to={here} />
                        <p className="small">{o.file_ref}: {st} → <b>{next}</b></p><Evidence folder={o.id} needed /><SubmitButton className="btn acc">Move file</SubmitButton></form></Popover>}
                    </div>}
                  </article>);
              })}
              {list.length === 0 && <span className="xs muted">No files</span>}
              {list.length > MAX && <Link className="small" href={`/shipments?view=${st === 'Invoiced' ? 'invoiced' : 'open'}&status=${encodeURIComponent(st)}`}>{list.length - MAX} more in the list</Link>}
            </section>);
        })}
      </div></div>
    </>
  );
}
