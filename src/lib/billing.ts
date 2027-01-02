import type { Tables } from './database.types';

/**
 * What the customer pays:
 *   Outlay: what Connex paid for them, billed back at cost, without VAT.
 *   Inlay: our own fees and the disbursement fee (a % of the outlay, agreed with each customer), with VAT.
 */
export const FEES = ['Agency fee', 'Customs clearance fee', 'Documentation fee', 'Handling fee', 'Transport fee'];
export interface Fee { n: string; a: number }
export interface Terms { /** VAT on our fees, in %. */ vat: number; /** The disbursement fee of this customer, in %. Null: none agreed. */ pct: number | null }

export const cents = (v: number) => Math.round(v * 100 + (v < 0 ? -1e-6 : 1e-6)) / 100;
export const feesOf = (v: unknown): Fee[] => (Array.isArray(v) ? (v as Fee[]) : []);

/** The percentages in Limits & thresholds. */
export function billing(settings: Record<string, unknown>) {
  const b = (settings['billing'] ?? {}) as { vat_pct?: number; disbursement_min_pct?: number; disbursement_max_pct?: number };
  return { vat: b.vat_pct ?? 20, min: b.disbursement_min_pct ?? 5, max: b.disbursement_max_pct ?? 7 };
}

export function invoiceParts(fee: number, outlay: number, t: Terms) {
  const disbursement = cents((outlay * (t.pct ?? 0)) / 100), vat = cents(((fee + disbursement) * t.vat) / 100);
  return { fee, outlay, disbursement, vat, amount: cents(fee + outlay + disbursement + vat) };
}

type Parts = Pick<Tables<'invoices'>, 'amount' | 'refund_amount' | 'disbursement_fee' | 'vat_amount'>;
/** Our fee on an invoice: what is left without the outlay, the disbursement fee and the VAT. */
export const feeOn = (i: Parts) => cents(i.amount - i.refund_amount - i.disbursement_fee - i.vat_amount);
