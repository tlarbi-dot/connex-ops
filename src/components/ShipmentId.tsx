'use client';
import { useEffect, useRef, useState } from 'react';
import { findShipmentId } from '@/app/actions';

/** Shipment ID box. It says at once when another file has the same one, and the form then waits. */
export function ShipmentId({ file, value, required, disabled }: { file?: string; value?: string | null; required?: boolean; disabled?: boolean }) {
  const [same, setSame] = useState<Awaited<ReturnType<typeof findShipmentId>>>(null);
  const box = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const check = (typed: string) => {
    clearTimeout(timer.current);
    setSame(null); box.current?.setCustomValidity('');
    timer.current = setTimeout(async () => {
      const hit = await findShipmentId(typed).catch(() => null);
      if (box.current?.value !== typed) return;                                   // typed on in the meantime
      const other = hit && hit.id !== file ? hit : null;
      setSame(other); box.current.setCustomValidity(other ? `This Shipment ID is already on file ${other.file_ref}.` : '');
    }, 300);
  };
  return (
    <label className="fld">
      <span>Shipment ID{required && <span className="late" title="Must be filled in"> *</span>}</span>
      <input ref={box} name="register_no" defaultValue={value ?? ''} required={required} disabled={disabled} maxLength={30} pattern="[A-Za-z0-9 \-]+" title="Letters, numbers and dashes" autoComplete="off" onChange={(e) => check(e.target.value)} />
      {same ? <span className="xs late" role="alert">Already on file <a href={`/shipments/${same.id}`} target="_blank" rel="noreferrer">{same.file_ref}</a></span>
        : !value && file && !disabled && <span className="xs caution">This file has no Shipment ID yet</span>}
    </label>
  );
}
