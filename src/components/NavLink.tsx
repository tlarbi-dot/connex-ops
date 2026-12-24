'use client';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';

/** On the tablet rail the name floats beside the icon; this tells it how high. */
export const place = (e: { currentTarget: HTMLElement }) => e.currentTarget.style.setProperty('--y', `${e.currentTarget.getBoundingClientRect().top + 3}px`);

export function useIsOn(href: string) {
  const path = usePathname(), sp = useSearchParams();
  const [p, q] = href.split('?') as [string, string?];
  const mine = sp.get('view') === 'mine';
  if (q) return path === p && sp.toString().includes(q);
  if (p === '/dashboard' || p === '/settings') return path === p;
  return path.startsWith(p) && !(p === '/shipments' && (mine || path === '/shipments/new'));
}

export function NavLink({ href, children, className = 'nav' }: { href: string; children: React.ReactNode; className?: string }) {
  const on = useIsOn(href);
  return <Link href={href} className={`${className} ${on ? 'on' : ''}`} aria-current={on ? 'page' : undefined} onMouseEnter={place} onFocus={place}>{children}</Link>;
}
