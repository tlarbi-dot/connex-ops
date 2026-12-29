import 'server-only';
import { db } from '@/lib/supabase/server';
import type { Me, Profile } from '@/lib/auth';
import { invoiceStatus, cashStatus, loadSteps, ok } from '@/lib/data';

export async function loadFile(id: string) {
  const sb = db();
  const [s, containers, docs, custody, handovers, pays, cash, costs, invoices, jobs, moves, excs, ms, steps, comments, workSteps] = ok(await Promise.all([
    sb.from('shipments').select('*, customers(id, name, risk_rating, prepayment_required, credit_terms_days)').eq('id', id).maybeSingle(),
    sb.from('container_status').select('*').eq('shipment_id', id).order('container_no'),
    sb.from('documents').select('*').eq('shipment_id', id).eq('archived', false).order('created_at'),
    sb.from('document_custody').select('*, documents!inner(shipment_id)').eq('documents.shipment_id', id).eq('archived', false).order('taken_at', { ascending: false }),
    sb.from('handovers').select('*').eq('shipment_id', id).eq('archived', false).order('handed_at', { ascending: false }),
    sb.from('payment_requests').select('*').eq('shipment_id', id).eq('archived', false).order('created_at'),
    sb.from('cash_advances').select('*').eq('shipment_id', id).eq('archived', false).order('created_at'),
    sb.from('cost_lines').select('*').eq('shipment_id', id).eq('archived', false).order('created_at'),
    sb.from('invoices').select('*').eq('shipment_id', id).eq('archived', false).order('invoice_date'),
    sb.from('transport_jobs').select('*').eq('shipment_id', id).eq('archived', false).order('created_at'),
    sb.from('warehouse_movements').select('*').eq('shipment_id', id).eq('archived', false).order('moved_at', { ascending: false }),
    sb.from('exceptions').select('*').eq('shipment_id', id).eq('archived', false).order('created_at', { ascending: false }),
    sb.from('milestones').select('*').eq('shipment_id', id).order('changed_at'),
    sb.from('shipment_steps').select('*').eq('shipment_id', id).eq('archived', false),
    sb.from('comments').select('*').eq('shipment_id', id).eq('archived', false).order('created_at', { ascending: false }),
    loadSteps(),
  ]));
  return {
    s: s.data, containers: containers.data ?? [], docs: docs.data ?? [], custody: custody.data ?? [], handovers: handovers.data ?? [],
    pays: pays.data ?? [], cash: (cash.data ?? []).map((c) => ({ ...c, status: cashStatus(c) })), costs: costs.data ?? [], invoices: (invoices.data ?? []).map((i) => ({ ...i, status: invoiceStatus(i) })), jobs: jobs.data ?? [],
    moves: moves.data ?? [], excs: excs.data ?? [], ms: ms.data ?? [], steps: steps.data ?? [], comments: comments.data ?? [], workSteps,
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
