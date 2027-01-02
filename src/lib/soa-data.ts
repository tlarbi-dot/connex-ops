import 'server-only';
import { cache } from 'react';
import { db } from './supabase/server';
import { every, loadFacts } from './data';
import { soa } from './soa';

/** All statements at once. Only for pages behind canSeeBooks(): for others the receipts come back empty. */
export const loadSoa = cache(async () => {
  const [files, invoices, receipts] = await Promise.all([loadFacts(),
    every((a, b) => db().from('invoices').select('id, shipment_id, invoice_no, invoice_date, due_date, amount, refund_amount, disbursement_fee, vat_amount, amount_paid, paid_at, currency, fx_rate, status').eq('archived', false).neq('status', 'Draft').order('id').range(a, b)),
    every((a, b) => db().from('customer_receipts').select('id, shipment_id, received_on, amount, currency, fx_rate, reference').eq('archived', false).order('id').range(a, b))]);
  return { ...soa(files, invoices, receipts, new Date().toISOString().slice(0, 10)), invoices, receipts };
});
