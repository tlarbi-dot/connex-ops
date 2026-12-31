import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireMe } from '@/lib/auth';
import { db } from '@/lib/supabase/server';
import { isId, loadSettings, loadStaff, ok } from '@/lib/data';
import { canSeeMonthly, canWrite } from '@/lib/roles';
import { fmtDate } from '@/lib/format';
import { spanOf, type Figure, type Point, type Report } from '@/lib/management';
import { Icon } from '@/components/Icon';
import { PrintButton } from '@/components/PrintButton';
import { Back, Field, Popover, Select } from '@/components/form';
import { Empty, Fig, PageHead, Pill } from '@/components/ui';
import { SubmitButton } from '@/components/SubmitButton';
import { SendForm } from '@/components/SendForm';
import { addPoint, archiveReport, markChecked, saveReport } from '../actions';

export const metadata = { title: 'Management report' };
const HOME = '/reports/management', TOP = ['Files finished', 'Files invoiced', 'Revenue', 'Net profit', 'Margin', 'Cleared on time'];
const NEW: Point = { what: '', why: '', owner: '', owner_id: null, due: null, added: false };

export default async function ManagementReport(props: { params: Promise<{ id: string }>; searchParams: Promise<{ edit?: string }> }) {
  const [{ id }, { edit }] = [await props.params, await props.searchParams], me = await requireMe(), settings = await loadSettings();
  if (!isId(id)) notFound();
  if (!canSeeMonthly(me.profile, settings)) return <><PageHead art="report" title="Management report" /><section className="card"><Empty icon="lock">This page is only for the Managing Director and the people they choose on the Monthly report. Ask them if you need it.</Empty></section></>;
  const [{ data: row }, staff] = await Promise.all([db().from('management_reports').select('*').eq('id', id).eq('archived', false).maybeSingle().then(ok), loadStaff()]);
  if (!row) notFound();
  const r = row.report as unknown as Report, figures = row.figures as unknown as Figure[], span = spanOf(row.period, '9999-12-31'), write = canWrite(me.profile.role), here = `${HOME}/${id}`;
  const people = staff.filter((p) => p.active && p.role !== 'Viewer').map((p) => ({ value: p.id, label: `${p.full_name}, ${p.role}` })), hidden = <><input type="hidden" name="id" value={id} /><Back to={here} /></>;

  if (edit && write) return (
    <><PageHead art="report" title={`Change the report: ${span?.name ?? row.period}`} crumb={<Link href={here}>Back without saving</Link>} />
      <SendForm action={saveReport} className="stack lg">{hidden}
        <div className="card pad stack">
          <Field label="Main message" name="headline" defaultValue={r.headline} required />
          <label className="fld"><span>Summary</span><textarea name="summary" rows={8} defaultValue={r.summary} required /></label>
          <label className="fld"><span>What went well</span><textarea name="good" rows={6} defaultValue={r.good.join('\n')} /><span className="stamp">One point on each line.</span></label>
          <label className="fld"><span>Concerns</span><textarea name="concerns" rows={6} defaultValue={r.concerns.join('\n')} /><span className="stamp">One point on each line.</span></label>
        </div>
        <div className="card pad stack lg"><h2>Action points</h2><p className="small muted">To remove one, empty “What must be done”. The last box is for a new one.</p>
          {[...r.actions, NEW].slice(0, 20).map((p, i) => <div key={i} className="stack"><Field label={i < r.actions.length ? `${i + 1}. What must be done` : 'New action point'} name={`what_${i}`} defaultValue={p.what} /><Field label="Why" name={`why_${i}`} defaultValue={p.why} />
            <div className="form-grid"><Select label="Owner" name={`owner_${i}`} options={people} blank="Nobody yet" defaultValue={p.owner_id} /><Field label="Due" name={`due_${i}`} type="date" defaultValue={p.due} /></div></div>)}</div>
        <SubmitButton className="btn acc">Save the report</SubmitButton>
      </SendForm></>
  );

  const points = (title: string, list: string[], none: string) => <div className="card pad"><h2>{title}</h2>{list.length ? <ul className="points">{list.map((t, i) => <li key={i}>{t}</li>)}</ul> : <p className="muted">{none}</p>}</div>;
  return (
    <>
      <PageHead art="report" title="Management report" crumb={<Link href={HOME}>All management reports</Link>}
        sub={<>{span?.name ?? row.period}{span && ` · ${fmtDate(span.from)} to ${fmtDate(row.created_at.slice(0, 10) < span.to ? row.created_at : span.to)}`} · figures of {fmtDate(row.created_at)}, in {row.currency}</>}
        actions={<><PrintButton />{write && <><Link className="btn" href={`${here}?edit=1`}>Change the text</Link>
          <Popover label="Archive" cls="btn"><form action={archiveReport} className="stack"><input type="hidden" name="id" value={id} /><Back to={HOME} /><p>The report leaves this list. Actions already added to the team’s list stay there.</p><SubmitButton className="btn acc">Archive the report</SubmitButton></form></Popover></>}</>}>
        <div className="figs six">{TOP.map((l) => figures.find((f) => f.label === l)).filter((f) => !!f).map((f) => <Fig key={f.label} v={f.value} n={<><b>{f.label}</b><br />{f.before === '—' ? '' : `${f.before} before`}</>} />)}</div>
      </PageHead>
      <section className="stack lg">
        {r.check.length > 0 && <div className="callout orange no-print"><Icon name="alert" /><div className="stack xs-gap"><strong>Check this before you use the report</strong>{r.check.map((c) => <span key={c}>{c}</span>)}
          {write && <form action={markChecked}>{hidden}<SubmitButton className="btn sm">I have checked it</SubmitButton></form>}</div></div>}
        <div className="card pad stack"><h2>Summary</h2><p className="strong">{r.headline}</p>{r.summary.split(/\n+/).filter(Boolean).map((t, i) => <p key={i}>{t}</p>)}</div>
        <div className="grid-2">{points('What went well', r.good, 'Nothing listed.')}{points('Concerns', r.concerns, 'Nothing listed.')}</div>
        <div className="card"><div className="sec-head"><h2>Action points</h2></div>{r.actions.length === 0 ? <Empty>No action points.</Empty> :
          <div className="table-wrap"><table className="action-points"><thead><tr><th>What must be done</th><th>Owner</th><th>Due</th>{write && <th className="no-print" />}</tr></thead><tbody>{r.actions.map((p, i) => <tr key={i}>
            <td className="wrap"><b>{i + 1}. {p.what}</b>{p.why && <><br /><span className="small muted">{p.why}</span></>}</td><td className="wrap">{p.owner || '—'}</td><td className="nowrap">{p.due ? fmtDate(p.due) : '—'}</td>
            {write && <td className="no-print">{p.added ? <Pill cls="ok">On the list</Pill> : <Popover label="Add to actions" title="Add to Open actions"><form action={addPoint} className="stack">{hidden}<input type="hidden" name="n" value={i} />
              <p className="small">The action goes to Exceptions / actions, where all staff can read it. Take out anything they should not see.</p>
              <Field label="What must be done" name="description" defaultValue={p.what} type="textarea" required /><Select label="Owner" name="owner_id" options={people} blank="Nobody yet" defaultValue={p.owner_id} /><Field label="Due" name="due" type="date" defaultValue={p.due} />
              <SubmitButton className="btn acc">Add</SubmitButton></form></Popover>}</td>}</tr>)}</tbody></table></div>}</div>
        <div className="card"><div className="sec-head"><h2>Figures</h2></div><div className="table-wrap"><table><thead><tr><th>Figure</th><th className="r">{span?.name ?? row.period}</th><th className="r">Before</th></tr></thead><tbody>{figures.map((f) => <tr key={f.label}><td>{f.label}</td><td className="r">{f.value}</td><td className="r">{f.before}</td></tr>)}</tbody></table></div></div>
        <p className="xs muted">Text written by Claude, an AI, from the app’s figures. Staff may have changed it since. “Before” is the month or week before; a month that was not over is compared with the same days.</p>
      </section>
    </>
  );
}
