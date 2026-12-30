import type { Tables } from '@/lib/database.types';

export type Waybill = Tables<'waybills'>;
export interface Item { marks?: string; goods?: string; pkgs?: number; type?: string; kg?: number; cbm?: number }
/** What is printed on every waybill besides the address: the setting `waybill`. */
export interface Company { reg_no: string; tin: string; claim_days: number }

/** Lines of goods on one waybill. The database refuses more. */
export const MAX_ITEMS = 8;
/** Section E, left and right as on the paper. The database knows the same list. */
export const CONDITIONS = ['Received in good order', 'Shortage', 'Damage / breakage', 'Wet / contaminated', 'Seals intact on arrival', 'Seals broken / tampered', 'Packaging compromised', 'Partial delivery'] as const;
export const PACKAGES = ['PKG', 'BAGS', 'CARTONS', 'PALLETS', 'DRUMS', 'ROLLS', 'CRATES', 'BUNDLES', 'UNITS'];

export const company = (settings: Record<string, unknown>): Company => ({ reg_no: '', tin: '', claim_days: 7, ...(settings['waybill'] as Partial<Company> | undefined) });
export const itemsOf = (w: Pick<Waybill, 'items'>) => (Array.isArray(w.items) ? w.items : []) as Item[];
export const total = (items: Item[], k: 'pkgs' | 'kg' | 'cbm') => (items.some((i) => i[k] != null) ? Math.round(items.reduce((a, i) => a + (i[k] ?? 0), 0) * 1000) / 1000 : null);

/** Where the paper is made. */
export const pdfPath = (ids: string[], how: 'print' | 'download') => `/waybill-pdf?ids=${ids.join(',')}&${how}=1`;
export const MAX_PRINT = 50;
