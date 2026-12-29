import { ExcelButton } from './ExcelButton';
import { Children, Fragment, cloneElement, isValidElement, type ReactElement, type ReactNode } from 'react';

type El = ReactElement<{ children?: ReactNode; className?: string; colSpan?: number; 'data-label'?: string }>;
const text = (n: ReactNode): string => (typeof n === 'string' || typeof n === 'number' ? String(n) : Array.isArray(n) ? n.map(text).join('') : isValidElement(n) ? text((n as El).props.children) : '');
const flat = (n: ReactNode): El[] => Children.toArray(n).flatMap((c) => (!isValidElement(c) ? [] : c.type === Fragment ? flat((c as El).props.children) : [c as El]));

/**
 * The one table of the app. The heading stays in view, and on a phone every row becomes a short card:
 * each cell gets its column heading, and the first one with a heading becomes the title of the card.
 * excel = the name of the list: puts an Excel button above it that downloads what is on screen. false = the page has its own.
 * keep = stay a table on phones too (short tables of numbers).
 */
export function Table({ children, label, keep, excel }: { children: ReactNode; excel: string | false; label?: string; keep?: boolean }) {
  const parts = flat(children);
  const heads = parts.filter((p) => p.type === 'thead').flatMap((h) => flat(h.props.children)).flatMap((tr) => flat(tr.props.children)).map((th) => text(th.props.children).trim());
  const main = heads.findIndex((h) => h);
  const body = parts.map((p) => p.type !== 'tbody' ? p : cloneElement(p, { key: 'body' }, flat(p.props.children).map((tr) => tr.type !== 'tr' ? tr : cloneElement(tr, undefined,
    flat(tr.props.children).map((td, i) => {
      if (td.type !== 'td' || td.props.colSpan) return td;
      const t = text(td.props.children).trim();
      const more = i === main ? 'head' : !heads[i] && i < main ? 'pick' : t === '—' ? 'none' : '';
      return cloneElement(td, { 'data-label': heads[i] || undefined, className: `${td.props.className ?? ''} ${more}`.trim() || undefined }, <div>{td.props.children}</div>);
    })))));
  const wrap = <div className={`table-wrap${keep ? ' keep' : ''}`} tabIndex={0} role="region" aria-label={label ?? `Table: ${heads.filter(Boolean).slice(0, 3).join(', ')}`}><table>{body}</table></div>;
  return excel ? <div className="table-box"><div className="table-tools no-print"><ExcelButton name={excel} /></div>{wrap}</div> : wrap;
}
