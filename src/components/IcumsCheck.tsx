'use client';
import { useState } from 'react';
import { saveIcums } from '@/app/actions';
import { boxLabel, GATE_BOXES, ICUMS_BOXES, ICUMS_URL, joinIcums, plain, readIcums, sameBl, sameValue, type Gate, type Icums, type IcumsBox } from '@/lib/icums';
import { fmtDate } from '@/lib/format';
import { SubmitButton } from './SubmitButton';
import { Pill } from './ui';
import { Table } from './Table';

/** mine = what the file says now. may = the boxes this person may fill in. */
export function IcumsCheck({ id, here, mine, may, boxes, mayBoxes, freeEnd, last, gate }: {
  id: string; here: string; mine: Record<IcumsBox, string>; may: IcumsBox[]; boxes: string[]; mayBoxes: boolean; freeEnd: string | null; last: string | null; gate: Gate;
}) {
  const [got, setGot] = useState<Icums | null>(null), [wrong, setWrong] = useState('');
  const bl = mine.bl_or_awb_no;
  const read = (text: string) => {
    if (!text.trim()) return;
    const r = readIcums(text, gate);
    if (!r) return setWrong('This is not a Cargo Tracking result. Search on ICUMS first, wait for the result, then copy the whole page.');
    if (bl && !sameBl(bl, r.bl)) return setWrong(`This result is for BL ${r.bl}, but this file has BL ${bl}. Nothing was read.`);
    setWrong(''); setGot(joinIcums(got, r));
  };
  const show = (box: IcumsBox, v: string) => { const kind = ICUMS_BOXES.find((b) => b[0] === box)![2]; return !v ? '—' : kind === 'date' ? fmtDate(v) : kind === 'number' ? Number(v).toLocaleString('en-GB') : v; };
  const known = got ? ICUMS_BOXES.filter(([k]) => got.boxes[k]) : [];
  const same = known.filter(([k]) => mine[k] && sameValue(k, mine[k], got!.boxes[k]!)), differ = known.filter((b) => !same.includes(b));
  const fresh = got?.containers.filter((c) => !boxes.some((n) => plain(n) === c.no)) ?? [];
  const canSave = may.length > 0 || (mayBoxes && fresh.length > 0);
  return (
    <details className="card sunk pad icums">
      <summary><b>Check ICUMS</b> <span className="small muted">{last ?? 'Fill in this file from ICUMS Cargo Tracking'}</span></summary>
      <div className="stack gap-top">
        <ol className="small icums-how">
          <li><a href={ICUMS_URL} target="_blank" rel="noreferrer">Open ICUMS</a> and search under Cargo Tracking{bl ? <> for BL <b className="mono">{bl}</b></> : ' for the BL number'}. No login is needed.{/^[A-Z]{4}\d/.test(bl) && <> If it finds nothing, try without the first letters: <b className="mono">{bl.slice(4)}</b>.</>}</li>
          <li>On the result, press <kbd>Ctrl</kbd> + <kbd>A</kbd>, then <kbd>Ctrl</kbd> + <kbd>C</kbd>.</li>
          <li>Click the box below and press <kbd>Ctrl</kbd> + <kbd>V</kbd>. Nothing is saved until you press Save.</li>
        </ol>
        <label className="fld">Paste the ICUMS page here
          <textarea className="icums-paste" value="" placeholder={got ? 'Paste again to add or replace' : ''} onChange={(e) => read(e.target.value)} /></label>
        {wrong && <p className="small late" role="alert">{wrong}</p>}
        {got && <form action={saveIcums} className="stack" key={JSON.stringify(got)}>
          <input type="hidden" name="id" value={id} /><input type="hidden" name="back" value={here} /><input type="hidden" name="icums_status" value={got.status} />
          <div className="row"><span className="small">ICUMS says: BL <b className="mono">{got.bl}</b></span>{got.status && <Pill cls="info">{got.status}</Pill>}</div>
          {!bl && <p className="small late">This file has no BL number, so check that this is the right shipment.</p>}
          {differ.length > 0 && <Table excel={false} label="File and ICUMS">
            <thead><tr><th aria-label="Save" /><th>Box</th><th>This file</th><th>ICUMS</th></tr></thead>
            <tbody>{differ.map(([k]) => { const label = boxLabel(k, gate); return (
              <tr key={k}>
                <td>{may.includes(k) ? <input type="checkbox" name="use" value={k} defaultChecked={!mine[k] || GATE_BOXES.includes(k)} aria-label={`Save ${label}`} /> : <span className="xs muted">Not your role</span>}
                  <input type="hidden" name={`new_${k}`} value={got.boxes[k]} /><input type="hidden" name={`was_${k}`} value={mine[k]} /></td>
                <td><b>{label}</b></td><td>{show(k, mine[k])}{mine[k] && <div className="xs late">Different</div>}</td><td>{show(k, got.boxes[k]!)}</td>
              </tr>); })}</tbody>
          </Table>}
          {differ.some(([k]) => GATE_BOXES.includes(k)) && <p className="small"><b>Gate {gate}:</b> ICUMS shows the cargo {gate === 'in' ? 'went into the port' : 'left'} on {fmtDate(got.boxes.cleared_on!)}. That day becomes the customs cleared and the delivered date.</p>}
          {(gate === 'in' ? /gate[ -]?in/i : /gate[ -]?out/i).test(got.status) && !got.boxes.cleared_on && <p className="small late">ICUMS says {got.status}, but the page you copied does not show the day. Click <b>Tracking List</b> on the ICUMS page, copy the page again and paste it above.</p>}
          {gate === 'in' && /gate[ -]?out/i.test(got.status) && !got.boxes.cleared_on && <p className="small">ICUMS says {got.status}. For an export the day of the <b>gate in</b> counts, and this page does not show one.</p>}
          {fresh.length > 0 && <fieldset><legend>Containers not on this file</legend>
            <div className="stack">{fresh.map((c) => <label key={c.no} className="tick-label">{mayBoxes && <input type="checkbox" name="box" value={[c.no, c.size, c.seal].join('|')} defaultChecked />}<span><b className="mono">{c.no}</b> · {c.size}{c.seal && <> · seal {c.seal}</>}</span></label>)}</div>
            {!mayBoxes && <p className="small muted">Your role cannot add containers.</p>}</fieldset>}
          {got.listed > 0 && !got.containers.length && <p className="small">ICUMS lists {got.listed} container{got.listed > 1 ? 's' : ''}. To read them, click <b>Container List</b> on the ICUMS page, copy the page again and paste it above.</p>}
          {got.demurrage && got.demurrage !== freeEnd && <p className="small"><b>Demurrage:</b> ICUMS shows {fmtDate(got.demurrage)}{freeEnd ? <>, this file counts free time until {fmtDate(freeEnd)}</> : ''}. Ask the shipping line which date is right. This is not saved.</p>}
          <p className="small muted">{same.length ? `${same.length} box${same.length > 1 ? 'es are' : ' is'} already the same: ${same.map((b) => boxLabel(b[0], gate)).join(', ')}.` : ''} {differ.some(([k]) => mine[k]) && `Boxes that differ are not ticked, except the gate-${gate} dates: tick one to replace what the file says.`}</p>
          {canSave && <div><SubmitButton className="btn pri">Save the ticked boxes</SubmitButton></div>}
        </form>}
      </div>
    </details>
  );
}
