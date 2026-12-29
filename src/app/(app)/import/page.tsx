import { redirect } from 'next/navigation';
import { requireMe } from '@/lib/auth';
import { db } from '@/lib/supabase/server';
import { every, staffMap } from '@/lib/data';
import { isManager } from '@/lib/roles';
import { fmtDateTime } from '@/lib/format';
import { PageHead, Empty } from '@/components/ui';
import { ImportRegister } from './ImportRegister';
import { Table } from '@/components/Table';
import { x } from '@/lib/cells';

export const metadata = { title: 'Import register' };

export default async function ImportPage() {
  const me = await requireMe();
  if (!isManager(me.profile.role)) redirect('/dashboard');
  const [runs, names] = await Promise.all([every((a, b) => db().from('import_runs').select('*').order('created_at', { ascending: false }).order('id').range(a, b)), staffMap()]);
  return (
    <>
      <PageHead art="importer" title="Import the Excel register" sub={<>Reads the sheet MASTER SHIPMENT. You see what it will do before anything is saved, and you can run it again later: files already here keep what the team typed.</>} />
      <ImportRegister />
      <section className="card"><div className="sec-head"><h2>Earlier imports</h2></div>
        {!runs.length ? <Empty>No imports yet.</Empty> : <Table excel="Imports"><thead><tr><th>When</th><th>File</th><th>By</th><th className="r">New files</th><th className="r">Filled in</th><th className="r">No change</th><th>Notes</th></tr></thead>
          <tbody>{runs.map((r) => { const w = r.warnings as string[]; return <tr key={r.id}><td>{fmtDateTime(r.created_at)}</td><td className="wrap">{r.file_name}</td><td>{names.get(r.created_by ?? '') ?? '—'}</td><td className="r">{r.files_created}</td><td className="r">{r.files_updated}</td><td className="r">{r.files_skipped}</td><td className="wrap" {...x(w.join('\n'))}>{w.length ? <details><summary>{w.length} to check</summary><ul className="small list">{w.map((x, i) => <li key={i}>{x}</li>)}</ul></details> : '—'}</td></tr>; })}</tbody></Table>}
      </section>
    </>
  );
}
