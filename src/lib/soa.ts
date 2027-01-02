import type { Tables } from './database.types';
import type { Facts } from './facts';
import { bandOf } from './aging';
import { completedOn, fileDate } from './metrics';

/**
 * Statement of account. Every file that is Invoiced or Closed counts as owed until a payment is recorded.
 *   With invoices in the app: one line per issued invoice, less what was paid on it.
 *   Without one (files of the register): one line for the price of the file, less the customer receipts.
 */
export type SoaInvoice = Pick<Tables<'invoices'>, 'id' | 'shipment_id' | 'invoice_no' | 'invoice_date' | 'due_date' | 'amount' | 'refund_amount' | 'disbursement_fee' | 'vat_amount' | 'amount_paid' | 'paid_at' | 'currency' | 'fx_rate' | 'status'>;
export type Receipt = Pick<Tables<'customer_receipts'>, 'id' | 'shipment_id' | 'received_on' | 'amount' | 'currency' | 'fx_rate' | 'reference'>;
export interface SoaLine { key: string; file: Facts; invoice: SoaInvoice | null; date: string; dateIs: 'Invoiced' | 'Finished' | 'Came in'; currency: string; fx_rate: number; amount: number; paid: number; left: number; days: number; band: string }

const round = (v: number) => Math.round(v * 100) / 100;
const isBilled = (s: Facts) => s.status === 'Invoiced' || s.status === 'Closed';

export function soa(files: Facts[], invoices: SoaInvoice[], receipts: Receipt[], today: string): { lines: SoaLine[]; noPrice: Facts[] } {
  const lines: SoaLine[] = [], noPrice: Facts[] = [];
  const by = <T extends { shipment_id: string }>(xs: T[]) => { const m = new Map<string, T[]>(); for (const x of xs) m.set(x.shipment_id, [...(m.get(x.shipment_id) ?? []), x]); return m; };
  const inv = by(invoices.filter((i) => i.status !== 'Draft')), rec = by(receipts);
  const add = (l: Omit<SoaLine, 'left' | 'days' | 'band'>) => {
    const days = Math.max(0, Math.round((Date.parse(today) - Date.parse(l.date)) / 86_400_000));
    lines.push({ ...l, paid: round(l.paid), left: round(Math.max(0, l.amount - l.paid)), days, band: bandOf(days) });
  };
  for (const file of files) {
    const mine = (inv.get(file.id) ?? []).sort((a, b) => a.invoice_date.localeCompare(b.invoice_date) || a.invoice_no.localeCompare(b.invoice_no));
    let got = (rec.get(file.id) ?? []).reduce((t, r) => t + r.amount * r.fx_rate, 0);   // in GHS
    if (mine.length) {
      // Money that came in before the invoice was made counts on the oldest one first.
      for (const i of mine) {
        const use = Math.min(got, Math.max(0, i.amount - i.amount_paid) * i.fx_rate); got -= use;
        add({ key: i.id, file, invoice: i, date: i.invoice_date, dateIs: 'Invoiced', currency: i.currency, fx_rate: i.fx_rate, amount: i.amount, paid: i.amount_paid + use / i.fx_rate });
      }
    } else if (isBilled(file)) {
      if (!file.revenue) { noPrice.push(file); continue; }
      const on = file.invoiced_at ?? file.invoice_sent_on, end = completedOn(file);
      add({ key: file.id, file, invoice: null, date: (on ?? end ?? fileDate(file)).slice(0, 10), dateIs: on ? 'Invoiced' : end ? 'Finished' : 'Came in', currency: file.currency, fx_rate: file.fx_rate, amount: file.revenue, paid: got / file.fx_rate });
    }
  }
  return { lines: lines.sort((a, b) => a.date.localeCompare(b.date) || a.file.file_ref.localeCompare(b.file.file_ref)), noPrice };
}

/** What is still owed, per currency: the total and how old it is. */
export function owedBy(lines: SoaLine[]) {
  const m = new Map<string, { currency: string; total: number; bands: Record<string, number> }>();
  for (const l of lines) if (l.left > 0) {
    const t = m.get(l.currency) ?? { currency: l.currency, total: 0, bands: {} };
    t.total = round(t.total + l.left); t.bands[l.band] = round((t.bands[l.band] ?? 0) + l.left); m.set(l.currency, t);
  }
  return [...m.values()].sort((a, b) => b.currency.localeCompare(a.currency));
}
