import { isWorking, type Facts } from './facts';
import { completedOn, fileDate } from './metrics';

/** What a file waits for. Idle is counted next to the others: a file can be not cleared and idle. */
export const KINDS = [
  { key: 'clear', title: 'Not cleared', short: 'Not cleared', how: 'Days since the ship arrived. Without an arrival date, or for an export: since the file came in.' },
  { key: 'invoice', title: 'Cleared, not invoiced', short: 'Not invoiced', how: 'Days since the file was finished.' },
  { key: 'close', title: 'Invoiced, not closed', short: 'Not closed', how: 'Days since the invoice date.' },
  { key: 'idle', title: 'Idle', short: 'Idle', how: 'Open files nobody has touched. Days since the last activity.' },
] as const;
export type Kind = (typeof KINDS)[number]['key'];
export const LIMIT = 30;
export const BANDS = [{ key: '0', title: `Up to ${LIMIT} days`, from: 0, to: LIMIT }, { key: '31', title: '31–60 days', from: 31, to: 60 }, { key: '61', title: '61–90 days', from: 61, to: 90 }, { key: '91', title: 'Over 90 days', from: 91, to: Infinity }] as const;
export interface Aged { s: Facts; kind: Kind; since: string; basis: string; days: number }

/** Where one file waits, and since when. A ship that has not arrived yet does not make a file old. */
export function aged(s: Facts, today: string): Aged[] {
  const out: Aged[] = [], end = completedOn(s);
  const add = (kind: Kind, since: string, basis: string) => { const d = since.slice(0, 10), days = Math.round((Date.parse(today) - Date.parse(d)) / 86_400_000); if (days >= 0) out.push({ s, kind, since: d, basis, days }); };
  if (s.status === 'Closed') return out;
  if (s.status === 'Invoiced') { const d = s.invoiced_at ?? s.invoice_sent_on; add('close', d ?? end ?? fileDate(s), d ? 'Invoiced' : end ? 'Finished' : 'Came in'); }
  else if (end) add('invoice', end, 'Finished');
  else {
    const eta = s.eta && !(s.etd && s.eta < s.etd) ? s.eta : null;
    if (s.service_type === 'Export' || !(s.ata ?? eta)) add('clear', fileDate(s), 'Came in');
    else if (s.ata) add('clear', s.ata, 'Arrived');
    else add('clear', eta!, 'Expected');
  }
  if (isWorking(s)) add('idle', s.last_activity_at, 'Last activity');
  return out;
}
export const bandOf = (days: number) => BANDS.find((b) => days >= b.from && days <= b.to)!.key;
