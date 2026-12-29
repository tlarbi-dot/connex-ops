'use client';
import { useRef, useState } from 'react';
import { toIsoDate, toIsoDateTime } from '@/lib/format';
import { Icon } from './Icon';

type Cell = string | number | null;
export interface Sheet { head: string[]; rows: Cell[][] }

/** The words in a cell, without buttons and forms. Lines under each other are joined with a dot. */
function words(el: Element): string {
  let s = '';
  for (const n of el.childNodes) {
    if (n.nodeType === Node.TEXT_NODE) s += n.textContent;
    else if (n instanceof Element && !n.matches('button, form, dialog, select, input, svg, [role=img]')) {
      const t = words(n);
      s += n.matches('div, p, li, ul, details') && s.trim() && t ? ` · ${t}` : t;
    }
  }
  return s.replace(/\s+/g, ' ').trim();
}

/** Text to a real number or date where it is one. */
function typed(t: string, number: boolean): Cell {
  if (!t || t === '—') return null;
  if (number && /^[−-]?[\d,]+(\.\d+)?$/.test(t)) return Number(t.replace(/,/g, '').replace('−', '-'));
  return /^\d\d\/\d\d\/\d{4}$/.test(t) ? toIsoDate(t) : /^\d\d\/\d\d\/\d{4}, \d\d:\d\d$/.test(t) ? toIsoDateTime(t) : t;
}

/** The table on screen as rows: same filters, same columns, nothing this person may not see. Columns without a heading (buttons) stay out. */
export function readTable(table: HTMLTableElement): Sheet {
  const heads = [...table.tHead!.rows[0]!.cells].map(words);
  const lines = [...table.tBodies].flatMap((b) => [...b.rows]).filter((r) => r.cells.length === heads.length);
  const more = heads.map(() => new Set<string>());
  const read = lines.map((r) => [...r.cells].map((td, i) => {
    const extra = JSON.parse(td.dataset.more ?? '{}') as Record<string, Cell>;
    if (heads[i]) Object.keys(extra).forEach((k) => more[i]!.add(k));
    return { v: td.dataset.x === undefined ? typed(words(td), td.classList.contains('r')) : (JSON.parse(td.dataset.x) as Cell), extra };
  }));
  const cols = heads.flatMap((h, i) => (h ? [i] : []));
  return {
    head: cols.flatMap((i) => [heads[i]!, ...more[i]!]),
    rows: read.map((r) => cols.flatMap((i) => [r[i]!.v, ...[...more[i]!].map((k) => r[i]!.extra[k] ?? null)])),
  };
}

/** Downloads the list as an Excel file: the table in the same box, or the rows given in `data`. Made in the browser, nothing is sent anywhere. */
export function ExcelButton({ name, data }: { name: string; data?: Sheet }) {
  const ref = useRef<HTMLButtonElement>(null), [state, setState] = useState<'' | 'busy' | 'failed'>('');
  const save = async () => {
    setState('busy');
    try {
      const sheet = data ?? readTable(ref.current!.closest('.table-box')!.querySelector('table')!);
      const { writeXlsx, fileName } = await import('@/lib/xlsx');
      const url = URL.createObjectURL(new Blob([writeXlsx(name, sheet.head, sheet.rows) as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      const a = Object.assign(document.createElement('a'), { href: url, download: fileName(name, 'xlsx') });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setState('');
    } catch { setState('failed'); }
  };
  return (
    <button type="button" ref={ref} className="btn sm excel no-print" onClick={save} disabled={state === 'busy'} aria-label={`Download as Excel: ${name}`}>
      <Icon name="download" size={16} />{state === 'failed' ? 'Did not work, try again' : 'Excel'}
    </button>
  );
}
