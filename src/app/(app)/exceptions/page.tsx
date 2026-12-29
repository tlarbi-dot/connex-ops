import Link from 'next/link';
import { requireMe } from '@/lib/auth';
import { db } from '@/lib/supabase/server';
import { every, latest, loadRefs, ok, loadStaff } from '@/lib/data';
import { ENUMS } from '@/lib/constants';
import { fmtDate } from '@/lib/format';
import { addAction, setActionStatus } from '@/app/actions';
import { ExceptionList, RaiseException } from '@/components/ExceptionList';
import { Back, Field, Popover, Select } from '@/components/form';
import { PageHead, Empty, Pill, one, type SP } from '@/components/ui';
import { Table } from '@/components/Table';
import { SubmitButton } from '@/components/SubmitButton';

export const metadata = { title: 'Exceptions & actions' };

export default async function ExceptionsPage(props: { searchParams: Promise<SP> }) {
  const searchParams = await props.searchParams;
  await requireMe();
  const sb = db();
  const resolved = one(searchParams.view) === 'resolved', full = one(searchParams.all) === '1';
  const q = () => sb.from('exceptions').select('*').eq('archived', false);
  const [excs, open, files, staff] = ok(await Promise.all([
    resolved ? latest(200, full, (a, b) => q().not('resolved_at', 'is', null).order('resolved_at', { ascending: false }).order('id').range(a, b))
      : every((a, b) => q().is('resolved_at', null).order('escalation_level', { ascending: false }).order('due').order('id').range(a, b)),
    every((a, b) => sb.from('actions').select('*').eq('archived', false).in('status', ['Open', 'In progress']).order('due', { nullsFirst: false }).order('id').range(a, b)),
    loadRefs(),
    loadStaff(),
  ]));
  const names = new Map(staff.map((s) => [s.id, s.full_name]));
  const people = staff.filter((s) => s.active).map((s) => ({ value: s.id, label: s.full_name }));
  const refs = new Map(files.map((f) => [f.id, f.file_ref]));
  const today = new Date().toISOString().slice(0, 10);
  return (
    <>
      <PageHead art="alert" title="Exceptions and actions" sub="Every problem has an owner, a due date and a level."
        actions={<RaiseException people={people} files={files.map((f) => ({ value: f.id, label: f.file_ref }))} back="/exceptions" />} />
      <section className="card">
        <div className="sec-head"><h2>Exceptions</h2><nav className="seg"><Link href="/exceptions" className={resolved ? '' : 'on'}>Open</Link><Link href="/exceptions?view=resolved" className={resolved ? 'on' : ''}>Resolved</Link></nav></div>
        {!excs.length ? <Empty icon="alert">{resolved ? 'Nothing resolved yet.' : 'No open exceptions.'}</Empty> : <ExceptionList rows={excs} names={names} people={people} back="/exceptions" refs={refs} />}
        {resolved && !full && excs.length === 200 && <p className="small pad">The latest 200. <Link href="/exceptions?view=resolved&all=1">Show all</Link></p>}
      </section>
      <section className="card">
        <div className="sec-head"><h2>Open actions</h2>
          <Popover label="Add an action" cls="btn"><form action={addAction} className="stack"><Back to="/exceptions" />
            <Select label="From" name="source" options={ENUMS.actionSource} defaultValue="Huddle" /><Field label="What must be done" name="description" required />
            <Select label="Owner" name="owner_id" options={people} blank="Nobody yet" /><Field label="Due" name="due" type="date" /><SubmitButton className="btn acc">Add</SubmitButton></form></Popover></div>
        {open.length === 0 ? <Empty>No open actions.</Empty> : (
          <Table excel="Open actions"><thead><tr><th>Action</th><th>From</th><th>Owner</th><th>Due</th><th>Status</th><th /></tr></thead>
            <tbody>{open.map((a) => (
              <tr key={a.id}><td className="wrap">{a.description}</td><td className="small">{a.source}</td><td>{names.get(a.owner_id ?? '') ?? <span className="late">Nobody</span>}</td><td className={a.due && a.due < today ? 'late' : ''}>{fmtDate(a.due)}</td><td><Pill v={a.status} /></td>
                <td><div className="actions-cell">{(a.status === 'Open' ? ['In progress', 'Done'] : ['Done']).map((s) => <form key={s} action={setActionStatus}><input type="hidden" name="id" value={a.id} /><input type="hidden" name="status" value={s} /><Back to="/exceptions" /><SubmitButton className="btn sm">{s === 'Done' ? 'Done' : 'Start'}</SubmitButton></form>)}</div></td></tr>))}</tbody></Table>)}
      </section>
    </>
  );
}
