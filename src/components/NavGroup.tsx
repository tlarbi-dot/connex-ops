'use client';
import { useEffect, useId, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Icon } from './Icon';

const KEY = 'connex.menu';
const read = (): Record<string, boolean> => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}; } catch { return {}; } };

/**
 * One drop down of the main menu. The group of the page you are on is open; the rest open with a click.
 * What a person opens or closes stays that way on their device. The icon rail on a tablet always shows every group.
 */
export function NavGroup({ label, paths, badge, hot, children }: { label: string; /** The pages in it. */ paths: string[]; badge?: number; hot?: boolean; children: React.ReactNode }) {
  const path = usePathname(), id = useId(), [choice, setChoice] = useState<boolean>();
  useEffect(() => setChoice(read()[label]), [label]);
  const here = paths.some((p) => path === p || path.startsWith(`${p}/`)), open = choice ?? here;
  const flip = () => { setChoice(!open); try { localStorage.setItem(KEY, JSON.stringify({ ...read(), [label]: !open })); } catch { /* private window: only for now */ } };
  return (
    <div className={`nav-group ${open ? '' : 'shut'}`}>
      <button type="button" className={`nav-label ${here ? 'here' : ''}`} aria-expanded={open} aria-controls={id} onClick={flip}>
        <span>{label}</span>{!open && badge ? <span className={`badge ${hot ? 'hot' : ''}`}>{badge}</span> : null}<Icon name="chevron" size={16} />
      </button>
      <div className="nav-items" id={id}>{children}</div>
    </div>
  );
}

/** A menu item with its own small drop down. The item itself still opens its page. */
export function NavSub({ label, path: root, link, children }: { label: string; path: string; link: React.ReactNode; children: React.ReactNode }) {
  const path = usePathname(), id = useId(), key = `sub.${root}`, [choice, setChoice] = useState<boolean>();
  useEffect(() => setChoice(read()[key]), [key]);
  const open = choice ?? path.startsWith(root);
  const flip = () => { setChoice(!open); try { localStorage.setItem(KEY, JSON.stringify({ ...read(), [key]: !open })); } catch { /* only for now */ } };
  return (
    <div className={`nav-sub ${open ? '' : 'shut'}`}>
      <div className="nav-row">{link}<button type="button" className="nav-more" aria-label={label} aria-expanded={open} aria-controls={id} onClick={flip}><Icon name="chevron" size={16} /></button></div>
      <div className="nav-kids" id={id}>{children}</div>
    </div>
  );
}
