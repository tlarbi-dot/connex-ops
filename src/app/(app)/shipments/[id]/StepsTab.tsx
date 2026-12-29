import { stepAction, setWaiting } from '@/app/actions';
import { WAITING_ON, stepMoves, undoMoves } from '@/lib/constants';
import { fmtDate, fmtDateTime, relTime } from '@/lib/format';
import { Back, Field, Popover, Select } from '@/components/form';
import { Evidence } from '@/components/Evidence';
import { Icon } from '@/components/Icon';
import { Pill } from '@/components/ui';
import { canFill, canWork } from '@/lib/roles';
import type { Ctx } from './data';
import { Table } from '@/components/Table';
import { x } from '@/lib/cells';
import { SubmitButton } from '@/components/SubmitButton';

const took = (a: string, b: string) => { const h = (Date.parse(b) - Date.parse(a)) / 3.6e6; return h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : h < 48 ? `${Math.round(h)} h` : `${Math.round(h / 24)} days`; };

/** The working steps of this file: what is done, by whom, how long it took and what comes next. */
export function StepsTab({ me, file, names, here }: Ctx) {
  const role = me.profile.role;
  const s = file.s;
  const row = new Map(file.steps.map((x) => [x.step, x]));
  const steps = file.workSteps.filter((w) => w.services.includes(s.service_type));
  const value = (col: string) => (s as unknown as Record<string, string | null>)[col];
  const nowAt = steps.findIndex((w) => w.key === s.next_step);
  const today = new Date().toISOString().slice(0, 10);
  const lateNow = !!s.next_action_due && Date.parse(s.next_action_due) < Date.now();
  const act = (step: string, todo: string) => <><input type="hidden" name="id" value={s.id} /><input type="hidden" name="step" value={step} /><input type="hidden" name="do" value={todo} /><Back to={here} /></>;
  return (
    <>
      <div className="steps-wrap" tabIndex={0} role="region" aria-label="Steps, scroll sideways">
        <ol className="steps" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(96px, 1fr))`, minWidth: steps.length * 96 }}>
          {steps.map((w, i) => {
            const d = value(w.date_column), r = row.get(w.key);
            const cls = d ? 'done' : r?.skipped ? 'skip' : i === nowAt ? (lateNow ? 'late' : 'now') : 'todo';
            return (
              <li key={w.key}><span className="dotrow"><span className={`dot ${cls}`}>{d ? <Icon name="check" size={16} stroke={2.5} /> : r?.skipped ? '–' : w.position}</span>{i < steps.length - 1 && <span className={`ln ${d ? 'd' : ''}`} />}</span>
                <span className={`small ${i === nowAt ? 'strong' : ''}`}>{w.label}</span><span className="xs muted">{d ? fmtDate(d) : r?.skipped ? 'Not needed' : i === nowAt ? 'Next' : ''}</span></li>);
          })}
        </ol>
      </div>
      <Table excel={`Steps ${s.file_ref}`}>
        <thead><tr><th>Step</th><th>Usually done by</th><th>Started</th><th>Done on</th><th>Recorded</th><th>Time taken</th><th /></tr></thead>
        <tbody>{steps.map((w, i) => {
          const d = value(w.date_column), r = row.get(w.key);
          return (
            <tr key={w.key} className={i === nowAt ? 'now' : undefined}>
              <td {...x(`${w.position}. ${w.label}`)}><b>{w.position}. {w.label}</b>{i === nowAt && <> <Pill cls="warn">Next</Pill></>}</td>
              <td className="small">{w.done_by}</td>
              <td className="small" {...x(r?.started_at, { 'Started by': names.get(r?.started_by ?? '') })}>{r?.started_at ? <>{fmtDateTime(r.started_at)}<div className="xs muted">{names.get(r.started_by ?? '')}</div></> : '—'}</td>
              <td>{d ? <b>{fmtDate(d)}</b> : r?.skipped ? <Pill cls="mute">Not needed</Pill> : '—'}</td>
              <td className="small" {...x(d ? r?.completed_at : null, { 'Recorded by': d && r?.completed_at ? names.get(r.completed_by ?? '') ?? 'System' : null, Note: r?.note })}>{d && r?.completed_at ? <>{fmtDateTime(r.completed_at)}<div className="xs muted">{names.get(r.completed_by ?? '') ?? 'System'}</div>{r.note && <div className="xs clip" title={r.note}>{r.note}</div>}</> : '—'}</td>
              <td className="small">{d && r?.started_at && r.completed_at ? took(r.started_at, r.completed_at) : !d && r?.started_at ? <span className="pill info">Running {took(r.started_at, new Date().toISOString())}</span> : '—'}</td>
              {/* Each role records its own steps; the read-only viewer's buttons are hidden by the page. */}
              <td><div className={`actions-cell ${canFill(role, w.date_column) ? '' : 'readonly'}`}>
                {!d && !r?.skipped && !r?.started_at && <form action={stepAction}>{act(w.key, 'start')}<SubmitButton className="btn sm">Start</SubmitButton></form>}
                {!d && <Popover label="Done" cls={i === nowAt ? 'btn sm acc' : 'btn sm'}><form action={stepAction} className="stack">{act(w.key, 'done')}<Field label={`${w.label} on`} name="date" type="date" defaultValue={today} required /><Evidence folder={s.id} needed={stepMoves(w, s, row.get('duty_paid')?.skipped)} placeholder={`e.g. ${w.label}, reference number`} /><SubmitButton className="btn acc">Save step</SubmitButton></form></Popover>}
                {!d && w.optional && !r?.skipped && <form action={stepAction}>{act(w.key, 'skip')}<SubmitButton className="btn sm">Not needed</SubmitButton></form>}
                {(d || r?.skipped) && <Popover label="Undo"><form action={stepAction} className="stack">{act(w.key, 'undo')}<p className="small">Opens “{w.label}” again{d && undoMoves(w, s, steps) ? ' and moves the file back to the stage its other dates show' : ''}.</p>{d && <Evidence folder={s.id} needed={undoMoves(w, s, steps)} placeholder="Why is this step opened again?" />}<SubmitButton className="btn danger">Open again</SubmitButton></form></Popover>}
              </div></td>
            </tr>);
        })}</tbody>
      </Table>
      {canWork(role, 'file') && <form action={setWaiting} className="card sunk pad stack">
        <input type="hidden" name="id" value={s.id} /><Back to={here} />
        <div className="row between"><h3>Is this file waiting on someone?</h3>{s.waiting_on && s.blocked_at && <Pill cls="warn">Waiting on {s.waiting_on.toLowerCase()} since {relTime(s.blocked_at)}</Pill>}</div>
        <div className="form-grid"><Select label="Waiting on" name="waiting_on" options={WAITING_ON} defaultValue={s.waiting_on} blank="Nobody" /><Field label="Why" name="blocked_reason" defaultValue={s.blocked_reason} placeholder="e.g. Customer has not paid the duty" /></div>
        <div><SubmitButton className="btn pri">Save</SubmitButton></div>
      </form>}
    </>
  );
}
