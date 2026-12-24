'use client';
import { useId, useRef, type ReactNode } from 'react';
import { Icon } from './Icon';

/** A button that opens a dialog holding a form (reason, file, amount…). On phones it is a sheet from the bottom. Esc, the cross or saving closes it. */
export function Popover({ label, children, cls = 'btn sm', title }: { label: ReactNode; children: ReactNode; cls?: string; title?: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null), id = useId();
  return (
    <>
      <button type="button" className={`${cls} write`} aria-haspopup="dialog" onClick={() => ref.current?.showModal()}>{label}</button>
      <dialog ref={ref} className="dlg" aria-labelledby={id} onClick={(e) => { if (e.target === ref.current) ref.current?.close(); }}>
        <div className="dlg-head"><h2 id={id}>{title ?? label}</h2><button type="button" className="btn quiet icon" aria-label="Cancel" onClick={() => ref.current?.close()}><Icon name="x" /></button></div>
        <div className="dlg-body">{children}</div>
      </dialog>
    </>
  );
}
