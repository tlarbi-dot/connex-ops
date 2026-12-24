'use client';
import { useState } from 'react';
import { findSameBl } from '@/app/actions';

/** BL box that says at once when another file already has the same number. */
export function BlCheck() {
  const [same, setSame] = useState<Awaited<ReturnType<typeof findSameBl>>>([]);
  return (
    <label className="fld">BL / AWB number
      <input name="bl_or_awb_no" onBlur={async (e) => setSame(await findSameBl(e.target.value).catch(() => []))} />
      {same.map((s) => <span key={s.id} className="xs late" role="alert">Already on file <a href={`/shipments/${s.id}`} target="_blank" rel="noreferrer">{s.file_ref}</a> ({s.customer}, {s.status})</span>)}
    </label>
  );
}
