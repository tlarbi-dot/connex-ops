'use client';
import { useEffect, useRef, type ReactNode } from 'react';

/** A row of tabs. On a small screen the open one is brought into view. */
export function Tabs({ label, open, className = 'tabs', children }: { label: string; open: string; className?: string; children: ReactNode }) {
  const row = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = row.current, on = el?.querySelector<HTMLElement>('.on, [aria-current]');
    if (el && on) el.scrollLeft = on.offsetLeft - el.offsetLeft - (el.clientWidth - on.offsetWidth) / 2;
  }, [open]);
  return <nav ref={row} className={className} aria-label={label}>{children}</nav>;
}
