/** The three kinds of files in the menu, and the customs regime behind them. */
export const GROUPS = [
  { k: 'import', label: 'Import', about: 'Import, warehousing and ex-warehouse' },
  { k: 'export', label: 'Export', about: 'Export and re-export' },
  { k: 'transit', label: 'Transit', about: 'Transit and transshipment' },
] as const;
export type Group = (typeof GROUPS)[number]['k'];
export const TRANSIT = 'Transit / transshipment';

interface Kind { service_type: string | null; regime: string | null }
/** The regime by the name people choose from. A file without one is a normal import or export, as its service says. */
export function regimeOf(s: Kind): string | null {
  if (!s.regime) return s.service_type === 'Import' || s.service_type === 'Export' ? s.service_type : null;
  return /transit|tran[s]?ship/i.test(s.regime) ? TRANSIT : s.regime;
}
/** Where a file belongs. The regime decides first, so a re-export that came in as an import is under Export. Transport and warehouse jobs without a regime are in none. */
export function groupOf(s: Kind): Group | null {
  const r = regimeOf(s) ?? '';
  if (r === TRANSIT) return 'transit';
  if (/export/i.test(r)) return 'export';
  if (/import|warehous/i.test(r)) return 'import';
  return s.service_type === 'Export' ? 'export' : s.service_type === 'Import' ? 'import' : null;
}
