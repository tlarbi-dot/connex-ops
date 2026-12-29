'use client';
import { useRef, useState } from 'react';
import { uploadFile, type Uploaded } from '@/lib/upload';

/** File box that uploads at once; the form then only sends a reference. The form cannot be sent while a file is on its way. */
export function FileField({ label, name, folder, required, multiple, accept, onReady }: { label: string; name: string; folder?: string; required?: boolean; multiple?: boolean; accept?: string; onReady?: (ready: boolean) => void }) {
  const [done, setDone] = useState<Uploaded[]>([]);
  const [msg, setMsg] = useState('');
  const [bad, setBad] = useState(false);
  const turn = useRef(0);
  async function pick(el: HTMLInputElement) {
    const my = ++turn.current;
    const files = [...(el.files ?? [])];
    setDone([]); setBad(false); setMsg(''); onReady?.(false);
    el.setCustomValidity('');
    if (!files.length) return;
    el.setCustomValidity('Wait until the file is uploaded.');
    setMsg('Uploading…');
    try {
      const up: Uploaded[] = [];
      for (const f of files) up.push(await uploadFile(f, folder));
      if (my !== turn.current) return;
      onReady?.(true);
      setDone(up); setMsg(files.length > 1 ? `${files.length} files ready` : 'File ready');
      el.setCustomValidity('');
    } catch (e) {
      if (my !== turn.current) return;
      setBad(true); setMsg((e as Error).message);
      el.setCustomValidity((e as Error).message);
    }
  }
  return (
    <label className="fld">{label}
      <input type="file" data-file={name} required={required} multiple={multiple} accept={accept} onChange={(e) => pick(e.currentTarget)} />
      {done.map((u) => <input key={u.path} type="hidden" name={name} value={JSON.stringify(u)} />)}
      <span className={bad ? 'xs late' : 'stamp'} role="status">{msg || 'Up to 20 MB'}</span>
    </label>
  );
}
