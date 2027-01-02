import 'server-only';
import { db } from '@/lib/supabase/server';
import type { Me, Profile } from '@/lib/auth';
import { invoiceStatus, cashStatus, loadSteps, noPrices, ok, LIMIT_REQUEST } from '@/lib/data';

const CUSTOMER = 'id, name, risk_rating, prepayment_required, credit_terms_days, disbursement_pct';

/** The file for a Field Clerk: the same row and customer, without the amounts. */
async function withoutPrices(id: string) {
  const sb = db();
  const s = await sb.rpc('field_files', { p_id: id }).maybeSingle();
  if (s.error || !s.data) return { data: null, error: s.error };
  const c = await sb.rpc('field_customers', { p_id: s.data.customer_id }).select(CUSTOMER).maybeSingle();
  return { data: { ...s.data, customers: c.data }, error: c.error };
}
const withPrices = (id: string) => db().from('shipments').select('*, customers(id, name, risk_rating, prepayment_required, credit_terms_days, disbursement_pct, rate_card)').eq('id', id).maybeSingle();

export async function loadFile(id: string) {
  const sb = db(), hide = await noPrices();
  const [s, containers, docs, custody, handovers, pays, cash, costs, invoices, jobs, moves, excs, ms, steps, comments, workSteps, limits, waybills] = ok(await Promise.all([
    hide ? withoutPrices(id) : withPrices(id),
    sb.from('container_status').select('*').eq('shipment_id', id).order('container_no'),
    sb.from('documents').select('*').eq('shipment_id', id).eq('archived', false).order('created_at'),
    sb.from('document_custody').select('*, documents!inner(shipment_id)').eq('documents.shipment_id', id).eq('archived', false).order('taken_at', { ascending: false }),
    sb.from('handovers').select('*').eq('shipment_id', id).eq('archived', false).order('handed_at', { ascending: false }),
    sb.from('payment_requests').select('*').eq('shipment_id', id).eq('archived', false).order('created_at'),
    sb.from('cash_advances').select('*').eq('shipment_id', id).eq('archived', false).order('created_at'),
    sb.from('cost_lines').select('*').eq('shipment_id', id).eq('archived', false).order('created_at'),
    sb.from('invoices').select('*').eq('shipment_id', id).eq('archived', false).order('invoice_date'),
    (hide ? sb.rpc('field_trucks', { p_shipment_id: id }) : sb.from('transport_jobs').select('*').eq('shipment_id', id)).eq('archived', false).order('created_at'),
    sb.from('warehouse_movements').select('*').eq('shipment_id', id).eq('archived', false).order('moved_at', { ascending: false }),
    sb.from('exceptions').select('*').eq('shipment_id', id).eq('archived', false).order('created_at', { ascending: false }),
    sb.from('milestones').select('*').eq('shipment_id', id).order('changed_at'),
    sb.from('shipment_steps').select('*').eq('shipment_id', id).eq('archived', false),
    sb.from('comments').select('*').eq('shipment_id', id).eq('archived', false).order('created_at', { ascending: false }),
    loadSteps(),
    sb.from('limit_requests').select(LIMIT_REQUEST).eq('shipment_id', id).in('status', ['Waiting', 'Approved', 'Rejected']).order('created_at', { ascending: false }),
    sb.from('waybills').select('*').eq('shipment_id', id).eq('archived', false).order('created_at'),
  ]));
  return {
    s: s.data, containers: containers.data ?? [], docs: docs.data ?? [], custody: custody.data ?? [], handovers: handovers.data ?? [],
    pays: pays.data ?? [], cash: (cash.data ?? []).map((c) => ({ ...c, status: cashStatus(c) })), costs: costs.data ?? [], invoices: (invoices.data ?? []).map((i) => ({ ...i, status: invoiceStatus(i) })), jobs: jobs.data ?? [],
    moves: moves.data ?? [], excs: excs.data ?? [], ms: ms.data ?? [], steps: steps.data ?? [], comments: comments.data ?? [], workSteps, limits: limits.data ?? [], waybills: waybills.data ?? [],
    // Without a list price there is nothing to measure a discount against.
    unpriced: hide ? null : !Object.keys((s.data?.customers as { rate_card?: object } | null)?.rate_card ?? {}).length ? 'No price list'
      : !containers.data?.length && !/\d\s*[xX×]\s*(20|40|45)/.test(s.data?.container_spec ?? '') ? 'No containers yet' : null,
  };
}
export type FileData = Awaited<ReturnType<typeof loadFile>> & { s: NonNullable<Awaited<ReturnType<typeof loadFile>>['s']> };

export interface Ctx {
  me: Me & { profile: Profile };
  file: FileData;
  names: Map<string, string>;
  people: { value: string; label: string }[];
  leads: { value: string; label: string }[];
  here: string;
  settings: Record<string, unknown>;
}
