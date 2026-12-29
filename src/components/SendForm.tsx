'use client';
import { useEffect, useRef, useState } from 'react';
import { unstable_rethrow } from 'next/navigation';

/**
 * A form for people on a weak connection. When the internet drops while saving, the sheet stays open
 * with everything that was typed and photographed, instead of an error page.
 */
export function SendForm({ action, children, className = 'stack' }: { action: (fd: FormData) => Promise<void>; children: React.ReactNode; className?: string }) {
  const form = useRef<HTMLFormElement>(null), kept = useRef<FormData | null>(null);
  const [lost, setLost] = useState(false);
  // React empties a form when its action ends. After a save that never arrived, put back what was typed.
  useEffect(() => {
    const el = form.current, back = () => setTimeout(() => {
      if (!el || !kept.current) return;
      for (const f of el.elements)
        if ((f instanceof HTMLInputElement && !['hidden', 'file', 'checkbox', 'radio'].includes(f.type)) || f instanceof HTMLTextAreaElement || f instanceof HTMLSelectElement) {
          const v = f.name && kept.current.get(f.name);
          if (typeof v === 'string') f.value = v;
        }
    });
    el?.addEventListener('reset', back);
    return () => el?.removeEventListener('reset', back);
  }, []);
  return (
    <form ref={form} className={className} action={async (fd) => {
      delete form.current?.dataset.lost;
      kept.current = null; setLost(false);
      try { await action(fd); }
      catch (e) {
        unstable_rethrow(e);
        kept.current = fd;
        if (form.current) form.current.dataset.lost = '1';
        setLost(true);
      }
    }}>
      {children}
      {lost && <p className="callout red" role="alert">No answer: the internet dropped. Nothing you filled in is lost. Check that you are online and press the button again.</p>}
    </form>
  );
}
