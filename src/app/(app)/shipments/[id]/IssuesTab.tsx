import { ExceptionList, RaiseException } from '@/components/ExceptionList';
import { Empty } from '@/components/ui';
import type { Ctx } from './data';

export function IssuesTab({ file, names, people, here }: Ctx) {
  return (
    <>
      <div className="row between"><h2>Exceptions on this file</h2><RaiseException shipmentId={file.s.id} people={people} back={here} /></div>
      {file.excs.length === 0 ? <Empty icon="alert">Nothing has gone wrong on this file.</Empty> : <ExceptionList rows={file.excs} names={names} people={people} back={here} />}
    </>
  );
}
