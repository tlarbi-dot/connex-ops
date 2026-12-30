'use client';
import { useEffect, useRef, useState } from 'react';
import { PERMITS, permitName, splitPermits, type Permit } from '@/lib/permits';
import { DateBox } from './DateBox';

/** A box that opens a list with ticks. Closes on a click outside or Esc. */
function Picker({ chosen, onToggle, disabled }: { chosen: string[]; onToggle: (name: string) => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false), [other, setOther] = useState('');
  const box = useRef<HTMLDivElement>(null), key = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    // Pressing a tick's name puts the focus on the page itself for a moment: that is not leaving the list.
    const out = (e: Event) => { if (!box.current?.contains(e.target as Node) && (e.type !== 'focusin' || (e.target as Element).matches('a, button, input, select, textarea, summary'))) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); key.current?.focus(); } };
    document.addEventListener('pointerdown', out); document.addEventListener('focusin', out); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', out); document.removeEventListener('focusin', out); document.removeEventListener('keydown', esc); };
  }, [open]);
  const add = () => { const n = permitName(other); if (n && !chosen.includes(n)) onToggle(n); setOther(''); };
  const list = [...PERMITS, ...chosen.filter((n) => !PERMITS.includes(n))];
  return (
    <div className="fld pick" ref={box}>
      <span id="permits-label">Permits needed</span>
      <button ref={key} type="button" className="pick-key" disabled={disabled} aria-expanded={open} aria-labelledby="permits-label permits-chosen" onClick={() => setOpen(!open)}>
        <span id="permits-chosen" className={chosen.length ? '' : 'muted'}>{chosen.join(', ') || 'Choose permits'}</span><i className="pick-arrow" aria-hidden="true" /></button>
      {open && <div className="pick-list" role="group" aria-labelledby="permits-label">
        <div className="pick-ticks">{list.map((n) => <label key={n}><input type="checkbox" checked={chosen.includes(n)} onChange={() => onToggle(n)} />{n}</label>)}</div>
        <div className="pick-other"><input className="input" aria-label="Another permit" placeholder="Another permit" maxLength={40} value={other} onChange={(e) => setOther(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} /><button type="button" className="btn sm" onClick={add}>Add</button></div>
        <button type="button" className="btn sm pri" onClick={() => { add(); setOpen(false); key.current?.focus(); }}>Done</button>
      </div>}
    </div>
  );
}

/** A new file: only which permits are needed. */
export function PermitNames({ start }: { start?: string | null }) {
  const [names, setNames] = useState(() => splitPermits(start));
  return <><input type="hidden" name="permit_agencies" value={names.join(', ')} />
    <Picker chosen={names} onToggle={(n) => setNames((l) => (l.includes(n) ? l.filter((x) => x !== n) : [...l, n]))} /></>;
}

/**
 * The permits of a file, each with the date it was submitted and approved.
 * They are only sent when somebody changed them, so saving another part of the file leaves them alone.
 * `applied` is the date on the file: the evidence box is told when the first submission moves it.
 */
export function PermitDates({ start, applied, disabled, children }: { start: Permit[]; applied: string | null; disabled?: boolean; children?: React.ReactNode }) {
  const [rows, setRows] = useState(start), [touched, setTouched] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const change = (next: Permit[]) => { setRows(next); setTouched(true); };
  const first = rows.map((r) => r.submitted_on).filter((d) => d !== null).sort()[0] ?? null;
  const moved = touched && rows.length > 0 && first !== applied;
  useEffect(() => { if (touched) field.current?.dispatchEvent(new Event('change', { bubbles: true })); }, [moved, touched]);
  const date = (i: number, key: 'submitted_on' | 'approved_on', iso: string) => { if ((rows[i]![key] ?? '') !== iso) change(rows.map((r, j) => (j === i ? { ...r, [key]: iso || null } : r))); };
  return (
    <>
      <input ref={field} type="hidden" name="permits" value={JSON.stringify(rows)} disabled={!touched} data-moved={moved ? 'yes' : undefined} />
      <Picker chosen={rows.map((r) => r.name)} disabled={disabled}
        onToggle={(n) => change(rows.some((r) => r.name === n) ? rows.filter((r) => r.name !== n) : [...rows, { name: n, submitted_on: null, approved_on: null }])} />
      {children}
      {rows.length > 0 && <table className="permit-rows"><caption className="sr">Dates of each permit</caption>
        <thead><tr><th scope="col">Permit</th><th scope="col">Date submitted</th><th scope="col">Date approved</th></tr></thead>
        <tbody>{rows.map((r, i) => <tr key={r.name}><th scope="row">{r.name}</th>
          <td className="fld"><DateBox aria-label={`${r.name} submitted`} defaultValue={r.submitted_on} disabled={disabled} onIso={(v) => date(i, 'submitted_on', v)} /></td>
          <td className="fld"><DateBox aria-label={`${r.name} approved`} defaultValue={r.approved_on} disabled={disabled} onIso={(v) => date(i, 'approved_on', v)} /></td></tr>)}</tbody></table>}
    </>
  );
}
