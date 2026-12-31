'use client';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';

/** On the tablet rail the name floats beside the icon; this tells it how high. */
export const place = (e: { currentTarget: HTMLElement }) => e.currentTarget.style.setProperty('--y', `${e.currentTarget.getBoundingClientRect().top + 3}px`);

/** `also`: a second page that belongs to the same menu item. `split`: its groups are items of their own. */
export function useIsOn(href: string, also?: string, split?: boolean) {
  const path = usePathname(), sp = useSearchParams();
  const [p, q] = href.split('?') as [string, string?];
  if (q) return path === p && sp.toString().includes(q);
  if (split && path === p && sp.get('group')) return false;
  if (p === '/dashboard' || p === '/settings') return path === p;
  return (path.startsWith(p) && !(p === '/shipments' && path === '/shipments/new')) || (!!also && path.startsWith(also));
}

export function NavLink({ href, also, split, children, className = 'nav' }: { href: string; also?: string; split?: boolean; children: React.ReactNode; className?: string }) {
  const on = useIsOn(href, also, split);
  return <Link href={href} className={`${className} ${on ? 'on' : ''}`} aria-current={on ? 'page' : undefined} onMouseEnter={place} onFocus={place}>{children}</Link>;
}
