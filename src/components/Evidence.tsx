'use client';
import { useEffect, useRef, useState } from 'react';
import { ENUMS } from '@/lib/constants';
import { FileField } from './FileField';
import { Select } from './form';

/**
 * Proof of a status change: a note or a file, one of the two is enough.
 * `needed` = this form moves the file. `watch` = it only moves the file when one of these boxes is changed.
 * The database has the last word (see milestone_needs_proof).
 */
export function Evidence({ folder, needed = false, watch, placeholder = 'e.g. Duty paid, receipt 12345' }: { folder?: string; needed?: boolean; watch?: readonly string[]; placeholder?: string }) {
  const [hasFile, setHasFile] = useState(false), [touched, setTouched] = useState(false);
  const note = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const form = note.current?.form;
    if (!form || !watch) return;
    const look = () => setTouched(watch.some((n) => { const el = form.elements.namedItem(n); return el instanceof HTMLInputElement && (el.value !== el.defaultValue || el.dataset.moved === 'yes'); }));
    form.addEventListener('input', look); form.addEventListener('change', look);
    return () => { form.removeEventListener('input', look); form.removeEventListener('change', look); };
  }, [watch]);
  const must = needed || touched;
  return (
    <>
      <label className="fld"><span>What happened{must && !hasFile && <span className="late" title="Write a note or add a file"> *</span>}</span>
        <textarea ref={note} name="note" required={must && !hasFile} placeholder={placeholder} />
        <span className="stamp">{must ? 'A note or a file is needed as evidence' : 'Optional'}</span></label>
      <FileField label="Evidence file" name="evidence" folder={folder} onReady={setHasFile} />
      {hasFile && <Select label="The file is a" name="evidence_type" options={ENUMS.docType} defaultValue="Other" />}
    </>
  );
}
