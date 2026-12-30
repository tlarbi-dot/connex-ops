import { db } from '@/lib/supabase/server';
import { isManager } from '@/lib/roles';
import { every } from '@/lib/data';
import { ExcelButton } from '@/components/ExcelButton';
import { fmtDate, fmtDateTime } from '@/lib/format';
import type { Permit } from '@/lib/permits';
import type { Ctx } from './data';

const HIDE = new Set(['id', 'created_at', 'created_by', 'updated_at', 'updated_by', 'shipment_id']);

export async function HistoryTab({ me, file, names }: Ctx) {
  const manager = isManager(me.profile.role);
  const ids = [file.s.id, ...[file.containers, file.docs, file.custody, file.handovers, file.pays, file.cash, file.costs, file.invoices, file.jobs, file.moves, file.excs, file.waybills].flatMap((l) => l.map((r) => r.id!))];
  const audit = manager ? await every((a, b) => db().from('audit_log').select('*').in('record_id', ids).order('at', { ascending: false }).order('id').range(a, b)) : [];
  const val = (v: unknown): string => {
    if (v == null || v === '') return 'empty';
    if (typeof v === 'string') return names.get(v) ?? (/^\d{4}-\d\d-\d\dT/.test(v) ? fmtDateTime(v) : /^\d{4}-\d\d-\d\d$/.test(v) ? fmtDate(v) : /^[0-9a-f]{8}-[0-9a-f]{4}-/.test(v) ? 'linked record' : v);
    if (Array.isArray(v) && v[0]?.name && 'submitted_on' in v[0]) return (v as Permit[]).map((p) => `${p.name} (submitted ${val(p.submitted_on)}, approved ${val(p.approved_on)})`).join('; ');
    return typeof v === 'object' ? JSON.stringify(v) : String(v);
  };
  const min = (v: string) => new Date(v).toISOString().slice(0, 16);
  // One line per changed field.
  const log = audit.flatMap((a) => {
    const n = (a.new_values ?? {}) as Record<string, unknown>, o = (a.old_values ?? {}) as Record<string, unknown>;
    const line = [min(a.at), a.user_id ? names.get(a.user_id) ?? 'Someone' : 'System', a.action, a.table_name.replace(/_/g, ' ').replace(/s$/, '')];
    const keys = a.action === 'insert' ? [] : Object.keys(n).filter((k) => !HIDE.has(k));
    return keys.length ? keys.map((k) => [...line, k.replace(/_/g, ' '), val(o[k]), val(n[k])]) : [[...line, null, null, null]];
  });
  return (
    <div className="grid-2">
      <section className="stack">
        <div className="row between"><h2>Stages</h2><ExcelButton name={`Status history ${file.s.file_ref}`} data={{ head: ['When', 'From', 'To', 'By', 'Note', 'Evidence file'], rows: [...file.ms].reverse().map((m) => [min(m.changed_at), m.status_from, m.status_to, m.changed_by ? names.get(m.changed_by) ?? null : 'System', m.note, m.evidence_file_id ? 'Yes' : 'No']) }} /></div>
        <ul className="tl">{[...file.ms].reverse().map((m) => (
          <li key={m.id}><span className="rail"><i /><b /></span>
            <div className="body"><b>{m.stage}. {m.status_to}</b>
              <span className="xs muted">{fmtDateTime(m.changed_at)} · {m.changed_by ? names.get(m.changed_by) : 'System'}{m.status_from && m.status_from !== m.status_to ? ` · from ${m.status_from}` : ''}</span>
              {m.note && <span className="small">{m.note}</span>}
              {m.evidence_file_id && <a className="small" href={`/files/${m.evidence_file_id}`} target="_blank" rel="noreferrer">Evidence</a>}</div></li>))}</ul>
      </section>
      <section className="stack">
        <div className="row between"><h2>Every change</h2>{manager && audit.length > 0 && <ExcelButton name={`Change log ${file.s.file_ref}`} data={{ head: ['When', 'Who', 'What', 'Record', 'Field', 'Before', 'After'], rows: log }} />}</div>
        {!manager ? <p className="small muted">The full change log is visible to managers.</p> : (
          <ul className="tl">{audit.map((a) => {
            const n = (a.new_values ?? {}) as Record<string, unknown>;
            const o = (a.old_values ?? {}) as Record<string, unknown>;
            return (
              <li key={a.id}><span className="rail"><i className={a.action === 'insert' ? 'two' : ''} /><b /></span>
                <div className="body">
                  <span><b>{a.user_id ? names.get(a.user_id) ?? 'Someone' : 'System'}</b> {a.action === 'insert' ? 'added' : a.action === 'archive' ? 'archived' : 'changed'} {a.table_name.replace(/_/g, ' ').replace(/s$/, '')}</span>
                  {a.action !== 'insert' && Object.keys(n).filter((k) => !HIDE.has(k)).map((k) => <span key={k} className="small"><span className="muted">{k.replace(/_/g, ' ')}:</span> {val(o[k])} → <b>{val(n[k])}</b></span>)}
                  <span className="xs muted">{fmtDateTime(a.at)}</span>
                </div></li>);
          })}</ul>)}
      </section>
    </div>
  );
}
