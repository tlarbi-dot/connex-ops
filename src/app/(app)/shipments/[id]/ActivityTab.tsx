import { addComment } from '@/app/actions';
import { fmtDateTime, relTime } from '@/lib/format';
import { Back } from '@/components/form';
import { Avatar, Empty } from '@/components/ui';
import { ExcelButton } from '@/components/ExcelButton';
import type { Ctx } from './data';
import { SubmitButton } from '@/components/SubmitButton';

export function ActivityTab({ file, names, here }: Ctx) {
  return (
    <>
      <form action={addComment} className="stack"><input type="hidden" name="id" value={file.s.id} /><Back to={here} />
        <label className="fld">Write to the team<textarea name="body" required maxLength={4000} placeholder="e.g. Spoke to the customer, duty will be paid tomorrow" /></label>
        <SubmitButton className="btn pri">Add comment</SubmitButton></form>
      {file.comments.length === 0 ? <Empty>No comments yet.</Empty> : (
        <><div className="table-tools"><ExcelButton name={`Comments ${file.s.file_ref}`} data={{ head: ['When', 'Who', 'Desk', 'Comment'], rows: file.comments.map((c) => [new Date(c.created_at).toISOString().slice(0, 16), names.get(c.created_by ?? '') ?? 'Someone', c.desk, c.body]) }} /></div>
        <ul className="stack talk">{file.comments.map((c) => { const n = names.get(c.created_by ?? '') ?? 'Someone'; return (
          <li key={c.id} className="row top"><Avatar name={n} size={32} /><div><b>{n}</b> <span className="xs muted" title={fmtDateTime(c.created_at)}>{c.desk ? `${c.desk} · ` : ''}{relTime(c.created_at)}</span><p>{c.body}</p></div></li>); })}</ul></>)}
    </>
  );
}
