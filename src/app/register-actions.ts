'use server';
import { revalidatePath } from 'next/cache';
import { requireMe } from '@/lib/auth';
import { friendly } from '@/lib/action';
import { isManager } from '@/lib/roles';
import { every } from '@/lib/data';
import { db } from '@/lib/supabase/server';
import type { Json, Tables, TablesInsert, TablesUpdate } from '@/lib/database.types';
import { nameScore } from '@/lib/intake/match';
import type { RegisterRow } from '@/lib/register';

/** Columns an import may fill. Everything else in the request is ignored. */
const COLS = ['service_type', 'mode', 'regime', 'register_no', 'register_status', 'register_remarks', 'shipper', 'cargo_description', 'bl_or_awb_no', 'container_spec', 'teu', 'shipping_line_or_airline', 'vessel_or_flight',
  'pre_alert_on', 'opened_on', 'etd', 'eta', 'ata', 'permit_agencies', 'permits_applied_on', 'permits_approved_on', 'permit_status', 'exemption_applied_on', 'exemption_approved_on', 'exemption_status', 'declaration_no', 'boe_submitted_on',
  'boe_assessed_on', 'boe_status', 'duty_paid_on', 'line_requested_on', 'line_paid_on', 'trucks_requested_on', 'trucks_received_on', 'truck_delay_days', 'cleared_on', 'invoiced_at', 'invoice_sent_on', 'closed_at', 'currency', 'quoted_amount',
  'estimated_cost', 'status', 'last_activity_at'] as const;
const FIXED = new Set(['service_type', 'register_no', 'status', 'last_activity_at', 'currency', 'quoted_amount', 'estimated_cost']);

export interface Known { registerNos: string[]; customers: string[] }
export async function registerKnown(): Promise<Known> {
  const me = await requireMe();
  if (!isManager(me.profile.role)) return { registerNos: [], customers: [] };
  const sb = db(), nos: string[] = [];
  for (let from = 0; ; from += 1000) {
    const { data } = await sb.from('shipments').select('register_no').not('register_no', 'is', null).order('id').range(from, from + 999);
    nos.push(...(data ?? []).map((r) => r.register_no!));
    if ((data ?? []).length < 1000) break;
  }
  const c = await every((a, b) => sb.from('customers').select('name, aliases').eq('archived', false).order('id').range(a, b));
  return { registerNos: nos, customers: c.flatMap((x) => [x.name, ...x.aliases]) };
}

export interface ImportResult { created: number; updated: number; same: number; errors: string[]; people: string[]; error?: string }

/** Saves up to 40 register rows. New files are added; on files already here only empty boxes are filled. */
export async function importRows(rows: (RegisterRow & { card: Json | null })[]): Promise<ImportResult> {
  const me = await requireMe();
  const out: ImportResult = { created: 0, updated: 0, same: 0, errors: [], people: [] };
  if (!isManager(me.profile.role)) return { ...out, error: 'Only a manager can import the register.' };
  if (!Array.isArray(rows) || rows.length > 40) return { ...out, error: 'Too many rows at once.' };
  const sb = db();
  const [customers, { data: staff, error: e2 }, { data: old, error: e3 }] = await Promise.all([
    every((a, b) => sb.from('customers').select('id, name, aliases').eq('archived', false).order('id').range(a, b)),
    sb.from('profiles').select('id, full_name').eq('archived', false),
    sb.from('shipments').select('*').in('register_no', rows.map((r) => String(r.registerNo))),
  ]);
  const failed = e2 ?? e3;
  if (failed) return { ...out, error: friendly(failed) };

  const custId = async (name: string, card: Json | null) => {
    const hit = customers.find((c) => [c.name, ...c.aliases].some((n) => nameScore(n, name) === 1));
    if (hit) return hit.id;
    const { data, error } = await sb.from('customers').insert({ name, ...(card ? { rate_card: card } : {}) }).select('id, name, aliases').single();
    if (error) throw error;
    customers.push(data);
    return data.id;
  };
  // "Ama" in the register is "Ama Sample" in the staff list, when there is only one.
  const personId = async (name: string | null) => {
    if (!name) return null;
    const hits = staff!.filter((p) => p.full_name.toLowerCase() === name.toLowerCase());
    const near = hits.length ? hits : staff!.filter((p) => p.full_name.toLowerCase().split(/\s+/).includes(name.toLowerCase()));
    if (near.length === 1) return near[0]!.id;
    if (near.length > 1) return null;
    const { data, error } = await sb.from('profiles').insert({ full_name: name, role: 'Officer', active: true }).select('id, full_name').single();
    if (error) throw error;
    staff!.push(data); out.people.push(name);
    return data.id;
  };

  for (const r of rows) {
    try {
      const f = Object.fromEntries(COLS.filter((k) => (r.file as Record<string, unknown>)[k] != null).map((k) => [k, (r.file as Record<string, unknown>)[k]])) as unknown as TablesInsert<'shipments'>;
      const was = old!.find((o) => o.register_no === f.register_no) as (Tables<'shipments'> & Record<string, unknown>) | undefined;
      if (was) {
        const patch = Object.fromEntries(Object.entries(f).filter(([k]) => !FIXED.has(k) && (was[k] === null || was[k] === ''))) as TablesUpdate<'shipments'>;
        if (!was.assigned_officer_id && r.officer) { const id = await personId(r.officer); if (id) patch.assigned_officer_id = id; }
        if (!Object.keys(patch).length) { out.same++; continue; }
        patch.status_note = `From the Excel register, file ${was.register_no}`;
        const { error } = await sb.from('shipments').update(patch).eq('id', was.id);
        if (error) throw error;
        out.updated++;
      } else {
        const { error } = await sb.from('shipments').insert({ ...f, customer_id: await custId(r.customer, r.card), assigned_officer_id: await personId(r.officer), file_ref: '' });
        if (error) throw error;
        out.created++;
      }
    } catch (e) { out.errors.push(`File ${r.registerNo}: ${friendly(e as { message: string })}`); }
  }
  return out;
}

export async function finishImport(run: { file: string; created: number; updated: number; skipped: number; warnings: string[] }) {
  const me = await requireMe();
  if (!isManager(me.profile.role)) return;
  await db().from('import_runs').insert({ file_name: run.file.slice(0, 200), files_created: run.created, files_updated: run.updated, files_skipped: run.skipped, warnings: run.warnings.slice(0, 500) });
  revalidatePath('/import');
}
