'use client';
import { useState } from 'react';
import { pdfPath } from '@/lib/waybill/parts';
import { Icon } from './Icon';

/** Is something typed in the form that is not saved yet? */
const changed = (f: HTMLFormElement) => [...f.elements].some((e) =>
  e instanceof HTMLInputElement ? !!e.name && e.type !== 'hidden' && (e.type === 'checkbox' ? e.checked !== e.defaultChecked : e.value !== e.defaultValue)
  : e instanceof HTMLTextAreaElement ? e.value !== e.defaultValue : false);

/** Print and Download. form = the form on the same page: what is typed there must be saved first, or the paper would show the old text. */
export function WaybillButtons({ ids, form, small, name }: { ids: string[]; form?: string; small?: boolean; name?: string }) {
  const [stop, setStop] = useState(false);
  const guard = (e: React.MouseEvent) => {
    const f = form ? (document.getElementById(form) as HTMLFormElement | null) : null, no = !!f && changed(f);
    setStop(no);
    if (no) e.preventDefault();
  };
  const cls = `btn ${small ? 'sm' : ''}`;
  return (
    <>
      <a className={`${cls} ${small ? '' : 'acc'}`} href={pdfPath(ids, 'print')} target="_blank" rel="noreferrer" onClick={guard} aria-label={name && `Print ${name}`}><Icon name="file" size={small ? 16 : 18} />Print</a>
      <a className={cls} href={pdfPath(ids, 'download')} onClick={guard} aria-label={name && `Download ${name}`}><Icon name="download" size={small ? 16 : 18} />{small ? 'PDF' : 'Download PDF'}</a>
      {stop && <span className="callout orange" role="alert">Save your changes first, then print.</span>}
    </>
  );
}
