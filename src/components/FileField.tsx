'use client';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useFormStatus } from 'react-dom';
import { onTouch, shrinkPhoto, uploadFile, type Uploaded } from '@/lib/upload';
import { Icon } from './Icon';

interface Item { key: string; file: File; picture?: string; state: 'busy' | 'ready' | 'failed'; msg?: string; up?: Uploaded }

/**
 * File box that uploads at once; the form then only sends a reference. The form cannot be sent while a file is on its way.
 * On a phone it also has a camera button. A file that did not go through stays here and can be sent again.
 * big = the camera first, with large buttons (the field pages).
 */
export function FileField({ label, name, folder, required, multiple, accept, onReady, big }: { label: string; name: string; folder?: string; required?: boolean; multiple?: boolean; accept?: string; onReady?: (ready: boolean) => void; big?: boolean }) {
  const [items, setItems] = useState<Item[]>([]);
  const box = useRef<HTMLInputElement>(null), id = useId();
  const ready = items.filter((i) => i.state === 'ready').length;
  const patch = (key: string, p: Partial<Item>) => setItems((all) => all.map((i) => (i.key === key ? { ...i, ...p } : i)));

  const send = useCallback(async (it: Item) => {
    patch(it.key, { state: 'busy', msg: undefined });
    try { patch(it.key, { state: 'ready', up: await uploadFile(it.file, folder) }); }
    catch (e) { patch(it.key, { state: 'failed', msg: navigator.onLine ? (e as Error).message : 'No internet. The file stays here until you are back online.' }); }
  }, [folder]);

  async function pick(list: FileList | null) {
    const files = [...(list ?? [])];
    if (!files.length) return;
    const fresh = files.map((file): Item => ({ key: crypto.randomUUID(), file, state: 'busy', picture: /^image\/(jpeg|png|webp)$/.test(file.type) ? URL.createObjectURL(file) : undefined }));
    setItems((old) => (multiple ? [...old, ...fresh] : fresh.slice(0, 1)));
    // One after the other: kinder to a weak connection and to the memory of the phone.
    for (const it of multiple ? fresh : fresh.slice(0, 1)) {
      const file = onTouch() ? await shrinkPhoto(it.file) : it.file;
      patch(it.key, { file });
      await send({ ...it, file });
    }
  }
  const drop = (key: string) => { if (box.current) box.current.value = ''; setItems((all) => all.filter((i) => i.key !== key)); };

  // Back online: send what is still here.
  useEffect(() => {
    const again = () => items.filter((i) => i.state === 'failed').forEach((i) => void send(i));
    window.addEventListener('online', again);
    return () => window.removeEventListener('online', again);
  }, [items, send]);

  const waiting = items.some((i) => i.state === 'busy'), failed = items.find((i) => i.state === 'failed');
  useEffect(() => {
    box.current?.setCustomValidity(waiting ? 'Wait until the file is uploaded.' : failed ? 'A file was not sent. Press Try again, or remove it.' : required && !ready ? 'Add a file first.' : '');
  }, [waiting, failed, required, ready]);
  const tell = useRef(onReady); tell.current = onReady;
  useEffect(() => tell.current?.(ready > 0 && !waiting), [ready, waiting]);

  // Empty the box once its form was saved, so the same photo is not sent twice. If the save never arrived, everything stays.
  const { pending } = useFormStatus(), was = useRef(false);
  useEffect(() => {
    if (was.current && !pending && !box.current?.form?.dataset.lost) { setItems([]); if (box.current) box.current.value = ''; }
    was.current = pending;
  }, [pending]);

  const input = <input ref={box} id={id} type="file" data-file={name} multiple={multiple} accept={accept} className={big ? 'sr' : undefined} aria-describedby={`${id}-s`} onChange={(e) => pick(e.currentTarget.files)} />;
  return (
    <div className={`fld filebox ${big ? 'big' : ''}`}>
      {big ? <span>{label}</span> : <label htmlFor={id}>{label}{required && <span className="late" title="Must be filled in"> *</span>}</label>}
      <div className="filebtns">
        <label className={`btn camera ${big && !items.length ? 'acc' : ''}`}><Icon name="camera" size={big ? 26 : 18} />{items.length && multiple ? 'Another photo' : items.length ? 'Take it again' : 'Take a photo'}
          <input type="file" accept="image/*" capture="environment" className="sr" onChange={(e) => { void pick(e.currentTarget.files); e.currentTarget.value = ''; }} /></label>
        {big ? <label className="btn"><Icon name="upload" size={20} />Choose from the phone{input}</label> : input}
      </div>
      {items.length > 0 && <ul className="files">{items.map((i) => (
        <li key={i.key} className={i.state}>
          {/* eslint-disable-next-line @next/next/no-img-element -- a picture that is only on this phone */}
          {i.picture ? <img src={i.picture} alt="" /> : <Icon name="file" size={24} />}
          <span className="grow"><span className="fname">{i.file.name}</span><span className={i.state === 'failed' ? 'xs late' : 'stamp'}>{i.state === 'busy' ? 'Uploading…' : i.state === 'ready' ? 'Ready' : i.msg}</span></span>
          {i.state === 'failed' && <button type="button" className="btn sm" onClick={() => send(i)}>Try again</button>}
          {i.state !== 'busy' && <button type="button" className="btn quiet icon" aria-label={`Remove ${i.file.name}`} onClick={() => drop(i.key)}><Icon name="x" size={18} /></button>}
          {i.up && <input type="hidden" name={name} value={JSON.stringify(i.up)} />}
        </li>))}</ul>}
      <span id={`${id}-s`} className="stamp" role="status">{waiting ? 'Uploading…' : ready ? (ready > 1 ? `${ready} files ready` : 'File ready') : 'Up to 20 MB'}</span>
    </div>
  );
}
