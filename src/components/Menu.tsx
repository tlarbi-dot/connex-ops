'use client';
import { useEffect, useRef, useState } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { Glyph } from './Glyph';
import { Icon } from './Icon';
import { NavLink } from './NavLink';

/** The main menu: fixed on a computer, a rail of icons on a tablet, and on a phone a panel opened from the bar at the bottom. */
export function Menu({ children, write, prices, red, next, toApprove }: { children: React.ReactNode; write: boolean; prices: boolean; red: number; next: number; toApprove: number }) {
  const [open, setOpen] = useState(false);
  const side = useRef<HTMLElement>(null), key = useRef<HTMLButtonElement>(null);
  const path = usePathname(), sp = useSearchParams();
  useEffect(() => setOpen(false), [path, sp]);
  useEffect(() => {
    if (!open) return;
    const main = document.getElementById('main'), back = key.current;
    main?.setAttribute('inert', '');
    document.body.style.overflow = 'hidden';
    side.current?.querySelector<HTMLElement>('.side-close')?.focus();
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    const wide = matchMedia('(min-width: 700px)'), grew = () => setOpen(false);
    document.addEventListener('keydown', esc); wide.addEventListener('change', grew);
    return () => { main?.removeAttribute('inert'); document.body.style.overflow = ''; document.removeEventListener('keydown', esc); wide.removeEventListener('change', grew); back?.focus(); };
  }, [open]);
  return (
    <>
      <nav ref={side} className={`side ${open ? 'open' : ''}`} aria-label="Main" id="menu">
        <button type="button" className="btn quiet icon side-close" aria-label="Close menu" onClick={() => setOpen(false)}><Icon name="x" /></button>
        {children}
      </nav>
      <nav className={`bottombar ${write ? '' : 'four'}`} aria-label="Quick menu" inert={open}>
        {/* A Field Clerk starts with their own work. The Command Center is in the menu. */}
        {!prices ? <NavLink href="/field" className=""><Glyph name="truck" size={28} />My work{next > 0 && <span className="badge">{next}<span className="sr"> to do</span></span>}</NavLink>
        : <NavLink href="/dashboard" className=""><Glyph name="dash" size={28} /><span aria-hidden="true">Command</span><span className="sr">Command Center</span>{red > 0 && <span className="badge">{red}<span className="sr"> late</span></span>}</NavLink>}
        <NavLink href="/shipments" className=""><Glyph name="ship" size={28} />Shipments</NavLink>
        {write && <NavLink href="/intake" className="drop-key"><Glyph name="upload" size={34} /><span aria-hidden="true">Drop</span><span className="sr">Drop a folder</span></NavLink>}
        {!prices && <NavLink href="/cash" className=""><Glyph name="cash" size={28} />My cash</NavLink>}
        {prices && <NavLink href="/payments" className=""><Glyph name="pay" size={28} />Payments{toApprove > 0 && <span className="badge">{toApprove}<span className="sr"> to approve</span></span>}</NavLink>}
        <button ref={key} type="button" aria-expanded={open} aria-controls="menu" onClick={() => setOpen(true)}><Glyph name="menu" size={28} />Menu</button>
      </nav>
    </>
  );
}
