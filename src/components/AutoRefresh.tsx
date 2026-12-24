'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

/** Fetches fresh data every minute while the page is in view and nobody is typing or ticking boxes. */
export function AutoRefresh({ seconds = 60 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const go = () => {
      if (document.hidden || document.querySelector('dialog[open], main input[name=ids]:checked')) return;
      if (/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName ?? '')) return;
      router.refresh();
    };
    const t = setInterval(go, seconds * 1000);
    document.addEventListener('visibilitychange', go);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', go); };
  }, [router, seconds]);
  return null;
}
