'use client';
import { useEffect } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { Icon } from './Icon';

/** Shows the ?ok= and ?err= messages that actions leave behind. Good news goes away by itself, problems stay until closed. */
export function Toast() {
  const sp = useSearchParams(), path = usePathname();
  const ok = sp.get('ok'), err = sp.get('err');
  const close = () => {
    const q = new URLSearchParams(window.location.search);
    q.delete('ok'); q.delete('err');
    window.history.replaceState(null, '', `${path}${q.size ? `?${q}` : ''}${window.location.hash}`);
  };
  useEffect(() => {
    if (!ok || err) return;
    const t = setTimeout(close, 7000);
    return () => clearTimeout(t);
  });
  return (
    <div className="toasts" role="status">
      {(ok || err) && (
        <div className={`toast ${err ? 'err' : ''}`}>
          <Icon name={err ? 'alert' : 'done'} /><span>{err ?? ok}</span>
          <button type="button" onClick={close} aria-label="Close message"><Icon name="x" size={18} /></button>
        </div>)}
    </div>
  );
}
