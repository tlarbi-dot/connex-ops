import Link from 'next/link';
import { raiseException, updateException } from '@/app/actions';
import { ENUMS, ESCALATION } from '@/lib/constants';
import { fmtDateTime, money } from '@/lib/format';
import { Field, Select, Popover, Back } from './form';
import { Pill } from './ui';
import type { Tables } from '@/lib/database.types';
import { Table } from '@/components/Table';
import { x } from '@/lib/cells';
import { SubmitButton } from '@/components/SubmitButton';

type Opt = { value: string; label: string };

export function ExceptionList({ rows, names, people, back, refs }: { rows: Tables<'exceptions'>[]; names: Map<string, string>; people: Opt[]; back: string; refs?: Map<string, string> }) {
  return (
    <Table excel="Exceptions">
      <thead><tr><th>Level</th><th>What</th>{refs && <th>File</th>}<th>Owner</th><th>Due</th><th className="r">Cost</th><th /></tr></thead>
      <tbody>{rows.map((e) => (
        <tr key={e.id}>
          <td><Pill cls={e.resolved_at ? 'ok' : e.escalation_level >= 3 ? 'bad' : 'warn'}>{e.resolved_at ? 'Resolved' : `${e.escalation_level} · ${ESCALATION[e.escalation_level]}`}</Pill></td>
          <td className="wrap" {...x(e.type, { Cause: e.root_cause, 'What happened': e.description, Resolved: e.resolved_at, 'How it was resolved': e.resolution })}><b>{e.type}</b>{e.root_cause && <span className="xs muted"> · cause: {e.root_cause}</span>}<div className="small">{e.description}</div>{e.resolution && <div className="xs muted">Resolved {fmtDateTime(e.resolved_at)}: {e.resolution}</div>}</td>
          {refs && <td>{e.shipment_id ? <Link className="mono" href={`/shipments/${e.shipment_id}?tab=issues`}>{refs.get(e.shipment_id) ?? 'Open file'}</Link> : <span className="muted">General</span>}</td>}
          <td>{names.get(e.owner_id ?? '') ?? <span className="late">Nobody</span>}</td>
          <td className={`small ${!e.resolved_at && e.due && e.due < new Date().toISOString() ? 'late' : ''}`}>{fmtDateTime(e.due)}</td>
          <td className="r" {...x(e.cost_impact)}>{money(e.cost_impact)}</td>
          <td>{!e.resolved_at && <div className="actions-cell">
            <Popover label="Assign"><form action={updateException} className="stack"><input type="hidden" name="id" value={e.id} /><input type="hidden" name="step" value="assign" /><Back to={back} />
              <Select label="Owner" name="owner_id" options={people} defaultValue={e.owner_id} blank="Nobody" /><Field label="Due" name="due" type="datetime-local" defaultValue={e.due?.slice(0, 16)} /><SubmitButton className="btn pri">Save</SubmitButton></form></Popover>
            {e.escalation_level < 4 && <Popover label="Escalate"><form action={updateException} className="stack"><input type="hidden" name="id" value={e.id} /><input type="hidden" name="step" value="escalate" /><Back to={back} />
              <p className="small">Moves to level {e.escalation_level + 1}: {ESCALATION[e.escalation_level + 1]}.</p><Select label="New owner" name="owner_id" options={people} blank="Keep the same" /><SubmitButton className="btn acc">Escalate</SubmitButton></form></Popover>}
            <Popover label="Resolve"><form action={updateException} className="stack"><input type="hidden" name="id" value={e.id} /><input type="hidden" name="step" value="resolve" /><Back to={back} />
              <Field label="How it was resolved" name="resolution" type="textarea" required /><Select label="Root cause" name="root_cause" options={ENUMS.rootCause} defaultValue={e.root_cause} blank="Choose…" required /><Field label="Cost impact (GHS)" name="cost_impact" type="number" defaultValue={e.cost_impact} /><SubmitButton className="btn acc">Resolve</SubmitButton></form></Popover>
          </div>}</td>
        </tr>))}</tbody>
    </Table>
  );
}

export function RaiseException({ shipmentId, files, people, back }: { shipmentId?: string; files?: Opt[]; people: Opt[]; back: string }) {
  return (
    <Popover label="Raise an exception" cls="btn acc">
      <form action={raiseException} className="stack">
        <Back to={back} />
        {shipmentId ? <input type="hidden" name="shipment_id" value={shipmentId} /> : <Select label="File" name="shipment_id" options={files ?? []} blank="Not about one file" />}
        <Select label="Type" name="type" options={ENUMS.exception} blank="Choose…" required />
        <Field label="What happened" name="description" type="textarea" required />
        <Select label="Level" name="escalation_level" options={[1, 2, 3, 4].map((n) => ({ value: String(n), label: `${n} · ${ESCALATION[n]}` }))} defaultValue="1" />
        <Select label="Owner" name="owner_id" options={people} blank="Nobody yet" />
        <Field label="Due" name="due" type="datetime-local" />
        <Field label="Cost impact (GHS)" name="cost_impact" type="number" />
        <SubmitButton className="btn acc">Raise</SubmitButton>
      </form>
    </Popover>
  );
}
