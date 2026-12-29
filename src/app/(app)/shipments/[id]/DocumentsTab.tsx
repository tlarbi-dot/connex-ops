import { addDocument, attachFile, setDocumentStatus, takeDocument, returnDocument, createHandover, confirmHandover } from '@/app/actions';
import { ENUMS } from '@/lib/constants';
import { fmtDateTime, relTime } from '@/lib/format';
import { Field, Select, Check, Popover, Back } from '@/components/form';
import Link from 'next/link';
import { FileField } from '@/components/FileField';
import { Empty, Pill } from '@/components/ui';
import { canWork } from '@/lib/roles';
import type { Ctx } from './data';
import { Table } from '@/components/Table';
import { SubmitButton } from '@/components/SubmitButton';

const CHECKLIST = ['Original BL / AWB', 'Commercial invoice', 'Packing list', 'Permits and exemptions', 'Declaration copy', 'Assessment and duty receipt'];

export function DocumentsTab({ me, file, names, people, here }: Ctx) {
  const role = me.profile.role, check = canWork(role, 'check_papers');
  const holder = new Map(file.custody.filter((c) => !c.returned_at).map((c) => [c.document_id, c]));
  return (
    <>
      {canWork(role, 'open_file') && <div className="row between write"><p className="small muted">Got several papers? Drop them all at once: the system sorts and reads them.</p><Link className="btn acc" href={`/intake?file=${file.s.id}`}>Drop papers for this file</Link></div>}
      {file.docs.length === 0 ? <Empty icon="file">No documents yet. Add the ones you expect, even before they arrive, so missing papers show up.</Empty> : (
        <Table>
          <thead><tr><th>Document</th><th>Status</th><th>Received</th><th>File</th><th>Who has the original</th><th /></tr></thead>
          <tbody>{file.docs.map((d) => {
            const h = holder.get(d.id);
            return (
              <tr key={d.id}>
                <td><b>{d.doc_type}</b> {d.is_original && <span className="pill info">Original</span>}</td>
                <td><Pill v={d.status} />{d.rejection_reason && <div className="xs late">{d.rejection_reason}</div>}</td>
                <td className="small">{fmtDateTime(d.received_at)}{d.uploaded_by && <div className="xs muted">{names.get(d.uploaded_by)}</div>}</td>
                <td>{d.file_path ? <a href={`/files/${d.id}`} target="_blank" rel="noreferrer" title={d.file_name ?? undefined}>Open</a> : canWork(role, 'papers') && (
                  <Popover label="Attach">
                    <form action={attachFile} className="stack">
                      <input type="hidden" name="id" value={d.id} /><Back to={here} />
                      <FileField label="File" name="file" required folder={file.s.id} />
                      <SubmitButton className="btn pri">Upload</SubmitButton>
                    </form>
                  </Popover>)}</td>
                <td className="small">{h ? <><b>{names.get(h.taken_by)}</b> · {relTime(h.taken_at)}<div className="xs muted">{h.purpose}</div></> : d.is_original ? <span className="muted">In the office</span> : '—'}</td>
                <td><div className={`actions-cell ${canWork(role, 'papers') ? '' : 'readonly'}`}>
                  {check && d.status !== 'Verified' && d.status !== 'Missing' && (
                    <form action={setDocumentStatus}><input type="hidden" name="id" value={d.id} /><input type="hidden" name="status" value="Verified" /><Back to={here} /><SubmitButton className="btn sm">Verify</SubmitButton></form>)}
                  {check && d.status !== 'Rejected' && d.status !== 'Missing' && (
                    <Popover label="Reject">
                      <form action={setDocumentStatus} className="stack">
                        <input type="hidden" name="id" value={d.id} /><input type="hidden" name="status" value="Rejected" /><Back to={here} />
                        <Field label="What is wrong" name="rejection_reason" required />
                        <SubmitButton className="btn danger">Reject</SubmitButton>
                      </form>
                    </Popover>)}
                  {d.is_original && (h ? (
                    <form action={returnDocument}><input type="hidden" name="id" value={h.id} /><Back to={here} /><SubmitButton className="btn sm">Returned</SubmitButton></form>
                  ) : (
                    <Popover label="Take original">
                      <form action={takeDocument} className="stack">
                        <input type="hidden" name="document_id" value={d.id} /><Back to={here} />
                        <Field label="Why are you taking it" name="purpose" required placeholder="e.g. To MSC for delivery order" />
                        <SubmitButton className="btn pri">I have it</SubmitButton>
                      </form>
                    </Popover>))}
                </div></td>
              </tr>);
          })}</tbody>
        </Table>
      )}

      <form action={addDocument} className="card sunk pad stack">
        <input type="hidden" name="shipment_id" value={file.s.id} /><Back to={here} />
        <h3>Add a document</h3>
        <div className="form-grid">
          <Select label="Type" name="doc_type" options={ENUMS.docType} blank="Choose…" required />
          <FileField label="File (optional)" name="file" folder={file.s.id} />
          <Select label="If no file: status" name="status" options={['Missing', 'Received']} defaultValue="Missing" />
          <Check label="This is an original" name="is_original" />
        </div>
        <div><SubmitButton className="btn pri">Add document</SubmitButton></div>
      </form>

      <section className="stack">
        <h2>Handovers between desks</h2>
        {file.handovers.length === 0 ? <p className="small muted">No handovers recorded.</p> : (
          <Table>
            <thead><tr><th>From → to</th><th>Handed</th><th>Checklist</th><th>Missing</th><th>Received</th></tr></thead>
            <tbody>{file.handovers.map((h) => {
              const list = (h.checklist as { item: string; ok: boolean }[]) ?? [];
              return (
                <tr key={h.id}>
                  <td>{names.get(h.from_user)} → <b>{names.get(h.to_user)}</b></td>
                  <td className="small">{fmtDateTime(h.handed_at)}</td>
                  <td className="small">{list.filter((c) => c.ok).length} of {list.length} items</td>
                  <td className="wrap small">{h.missing_items ?? '—'}{h.correction_owner_id && <div className="xs muted">To fix: {names.get(h.correction_owner_id)}{h.resubmission_due ? `, by ${fmtDateTime(h.resubmission_due)}` : ''}</div>}</td>
                  <td>{h.received_confirmed_at ? <Pill cls="ok">{fmtDateTime(h.received_confirmed_at)}</Pill> : h.to_user === me.profile.id ? (
                    <form action={confirmHandover}><input type="hidden" name="id" value={h.id} /><Back to={here} /><SubmitButton className="btn sm acc">Confirm I received it</SubmitButton></form>
                  ) : <Pill cls="warn">Waiting</Pill>}</td>
                </tr>);
            })}</tbody>
          </Table>
        )}
        {canWork(role, 'papers') && <details className="card pad">
          <summary>Hand this file to another desk</summary>
          <form action={createHandover} className="stack">
            <input type="hidden" name="shipment_id" value={file.s.id} /><Back to={here} />
            <input type="hidden" name="items" value={CHECKLIST.join('\n')} /><input type="hidden" name="items_checked" value="1" />
            <div className="form-grid">
              <Select label="Hand to" name="to_user" options={people.filter((p) => p.value !== me.profile.id)} blank="Choose…" required />
              <Select label="Who fixes anything missing" name="correction_owner_id" options={people} blank="—" />
              <Field label="Fix by" name="resubmission_due" type="datetime-local" />
            </div>
            <fieldset><legend className="small">Checklist: tick what is in the file</legend>
              <div className="form-grid">{CHECKLIST.map((c, i) => <Check key={c} label={c} name={`ok_${i}`} />)}</div>
            </fieldset>
            <Field label="Anything else missing" name="missing_items" />
            <div><SubmitButton className="btn pri">Record handover</SubmitButton></div>
          </form>
        </details>}
      </section>
    </>
  );
}
