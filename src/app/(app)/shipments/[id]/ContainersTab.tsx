import { addContainer, updateContainer } from '@/app/actions';
import { fmtDate, fmtDateTime, money, toInputDate, toInputDateTime } from '@/lib/format';
import { Field, Popover, Back } from '@/components/form';
import { Empty, Pill } from '@/components/ui';
import { canAddBox, canWork } from '@/lib/roles';
import type { Ctx } from './data';
import { Table } from '@/components/Table';
import { x } from '@/lib/cells';
import { SubmitButton } from '@/components/SubmitButton';

export function ContainersTab({ me, file, here, settings }: Ctx) {
  const ft = (settings['thresholds.free_time'] as { amber_days?: number; red_days?: number } | undefined) ?? {};
  const rag = (d: number | null) => (d == null ? null : d <= (ft.red_days ?? 3) ? 'Red' : d <= (ft.amber_days ?? 5) ? 'Amber' : 'Green');
  return (
    <div className={`stack lg ${canWork(me.profile.role, 'field') ? '' : 'readonly'}`}>
      {file.containers.length === 0 ? <Empty icon="ship">No containers on this file.</Empty> : (
        <Table excel={`Containers ${file.s.file_ref}`}>
          <thead><tr><th>Container</th><th>Size</th><th>Seal</th><th>Discharged</th><th>Free time ends</th><th>Released</th><th>Gated out</th><th>Demurrage</th><th>Empty return</th><th>Detention</th><th /></tr></thead>
          <tbody>{file.containers.map((c) => (
            <tr key={c.id}>
              <td className="mono">{c.container_no}</td>
              <td>{c.size_type ?? '—'}</td>
              <td className="mono small">{c.seal_no ?? '—'}</td>
              <td {...x(c.discharge_date, { 'Free days': c.free_days })}>{fmtDate(c.discharge_date)}{c.free_days != null && <div className="xs muted">{c.free_days} free days</div>}</td>
              <td {...x(c.free_time_end, { 'Days left': c.gated_out_at ? null : c.free_days_left })}>{c.free_time_end ? <>{fmtDate(c.free_time_end)}{!c.gated_out_at && <div><Pill v={rag(c.free_days_left)}>{(c.free_days_left ?? 0) < 0 ? `${-(c.free_days_left ?? 0)} d over` : `${c.free_days_left} d left`}</Pill></div>}</> : <span className="xs muted">needs discharge date and free days</span>}</td>
              <td className="small">{fmtDateTime(c.released_at)}</td>
              <td className="small">{fmtDateTime(c.gated_out_at)}</td>
              <td {...x(c.demurrage_days_to_date ?? 0, { 'Demurrage cost (GHS)': c.demurrage_cost })}>{(c.demurrage_days_to_date ?? 0) > 0 ? <span className="late">{c.demurrage_days_to_date} d</span> : '0'}{c.demurrage_cost != null && <div className="xs muted">{money(c.demurrage_cost)}</div>}</td>
              <td className="small" {...x(c.empty_return_due, { 'Empty returned': c.empty_returned_at })}>{c.empty_returned_at ? `Returned ${fmtDate(c.empty_returned_at)}` : c.empty_return_due ? `Due ${fmtDate(c.empty_return_due)}` : '—'}</td>
              <td {...x(c.detention_days_to_date ?? 0, { 'Detention cost (GHS)': c.detention_cost })}>{(c.detention_days_to_date ?? 0) > 0 ? <span className="late">{c.detention_days_to_date} d</span> : '0'}{c.detention_cost != null && <div className="xs muted">{money(c.detention_cost)}</div>}</td>
              <td>
                <Popover label="Update">
                  <form action={updateContainer} className="stack">
                    <input type="hidden" name="id" value={c.id!} /><Back to={here} />
                    <div className="form-grid two">
                      <Field label="Size / type" name="size_type" defaultValue={c.size_type} />
                      <Field label="Seal no." name="seal_no" defaultValue={c.seal_no} />
                      <Field label="Discharge date" name="discharge_date" type="date" defaultValue={toInputDate(c.discharge_date)} />
                      <Field label="Free days" name="free_days" type="number" min="0" defaultValue={c.free_days} />
                      <Field label="Released" name="released_at" type="datetime-local" defaultValue={toInputDateTime(c.released_at)} />
                      <Field label="Gated out" name="gated_out_at" type="datetime-local" defaultValue={toInputDateTime(c.gated_out_at)} />
                      <Field label="Empty return due" name="empty_return_due" type="date" defaultValue={toInputDate(c.empty_return_due)} />
                      <Field label="Empty returned" name="empty_returned_at" type="datetime-local" defaultValue={toInputDateTime(c.empty_returned_at)} />
                      <Field label="Demurrage cost" name="demurrage_cost" type="number" defaultValue={c.demurrage_cost} />
                      <Field label="Detention cost" name="detention_cost" type="number" defaultValue={c.detention_cost} />
                    </div>
                    <SubmitButton className="btn pri">Save</SubmitButton>
                  </form>
                </Popover>
              </td>
            </tr>))}</tbody>
        </Table>
      )}
      <form action={addContainer} className={`card sunk pad stack${canAddBox(me.profile.role) ? ' own' : ''}`}>
        <input type="hidden" name="shipment_id" value={file.s.id} /><Back to={here} />
        <h3>Add containers</h3>
        <div className="form-grid">
          <Field label="Container numbers" name="container_no" required placeholder="MSKU1234567, MSKU7654321" hint="Several at once: separate with commas or spaces" />
          <Field label="Size / type" name="size_type" placeholder="40HC" />
          <Field label="Seal no. (one container)" name="seal_no" />
          <Field label="Discharge date" name="discharge_date" type="date" />
          <Field label="Free days" name="free_days" type="number" min="0" />
        </div>
        <div><SubmitButton className="btn pri">Add</SubmitButton></div>
      </form>
    </div>
  );
}
