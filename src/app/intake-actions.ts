'use server';
import { requireMe } from '@/lib/auth';
import { friendly } from '@/lib/action';
import { canWork } from '@/lib/roles';
import { db } from '@/lib/supabase/server';
import type { Json } from '@/lib/database.types';
import { ENUMS } from '@/lib/constants';
import { every } from '@/lib/data';
import { sameCustomer } from '@/lib/intake/match';

/** The fields a folder can fill, with the name shown to the employee. */
export interface Existing { id: string; file_ref: string; customer_id: string; customer: string; service: string; status: string; officer: string | null; values: Record<string, string>; containers: string[]; how: string }
export interface Question { refs: string[]; bl?: string; declaration?: string; containers: string[]; shas: string[]; fixed?: string }
export interface Answer { match: Existing | null; onFile: Record<string, { id: string; file_ref: string }> }

const FIELDS = ['mode', 'regime', 'bl_or_awb_no', 'shipping_line_or_airline', 'vessel_or_flight', 'voyage', 'port_of_loading', 'port_of_discharge', 'etd', 'eta', 'ata', 'shipper', 'cargo_description', 'hs_codes', 'packages', 'weight_kg', 'declaration_no', 'permit_agencies',
  'pre_alert_on', 'permits_applied_on', 'permits_approved_on', 'boe_submitted_on', 'boe_assessed_on', 'duty_paid_on', 'cleared_on', 'delivered_at'] as const;

/** Looks for the open file each group of papers belongs to, and for papers that are already in the system. */
export async function matchShipments(questions: Question[]): Promise<Answer[]> {
  await requireMe();
  const sb = db();
  const qs = questions.slice(0, 200);
  const norm = (v?: string) => v?.toUpperCase().trim();
  const bls = [...new Set(qs.flatMap((q) => (q.bl ? [norm(q.bl)!, `MAEU${norm(q.bl)}`] : [])))];
  const list = async <T,>(values: string[], run: (v: string[]) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>) => {
    const out: T[] = [];
    for (let i = 0; i < values.length; i += 100) { const { data, error } = await run(values.slice(i, i + 100)); if (error) throw new Error(`Database: ${error.message}`); out.push(...(data ?? [])); }
    return out;
  };
  const cols = 'id, file_ref, bl_or_awb_no, declaration_no, status, created_at' as const;
  const [byRef, byBl, byBoe, byBox, bySha] = await Promise.all([
    list([...new Set(qs.flatMap((q) => q.refs))], (v) => sb.from('shipments').select(cols).eq('archived', false).in('file_ref', v)),
    list(bls, (v) => sb.from('shipments').select(cols).eq('archived', false).in('bl_or_awb_no', v)),
    list([...new Set(qs.flatMap((q) => (q.declaration ? [q.declaration] : [])))], (v) => sb.from('shipments').select(cols).eq('archived', false).in('declaration_no', v)),
    list([...new Set(qs.flatMap((q) => q.containers))], (v) => sb.from('containers').select(`container_no, shipments!inner(${cols}, archived)`).eq('archived', false).eq('shipments.archived', false).in('container_no', v)),
    list([...new Set(qs.flatMap((q) => q.shas))], (v) => sb.from('documents').select('sha256, shipment_id, shipments!inner(file_ref, archived)').eq('archived', false).eq('shipments.archived', false).in('sha256', v)),
  ]);
  type S = (typeof byRef)[number];
  const newest = (l: S[]) => [...l].sort((a, b) => Number(a.status === 'Closed') - Number(b.status === 'Closed') || b.created_at.localeCompare(a.created_at))[0];
  const picks = qs.map((q) => {
    if (q.fixed) return { id: q.fixed, how: 'You chose this file' };
    const bl = norm(q.bl);
    const ref = byRef.find((s) => q.refs.includes(s.file_ref)); if (ref) return { id: ref.id, how: `File number ${ref.file_ref}` };
    const b = bl && newest(byBl.filter((s) => s.bl_or_awb_no === bl || s.bl_or_awb_no === `MAEU${bl}`)); if (b) return { id: b.id, how: `Same BL / AWB ${bl}` };
    const d = q.declaration && newest(byBoe.filter((s) => s.declaration_no === q.declaration)); if (d) return { id: d.id, how: `Same declaration ${q.declaration}` };
    // Containers are used again and again: only a file still being worked on counts, and never one with another BL.
    const c = byBox.filter((x) => q.containers.includes(x.container_no)).map((x) => ({ s: x.shipments as unknown as S, no: x.container_no })).filter((x) => !['Invoiced', 'Closed'].includes(x.s.status) && !(bl && x.s.bl_or_awb_no && x.s.bl_or_awb_no !== bl));
    const best = newest(c.map((x) => x.s)); if (best) return { id: best.id, how: `Same container ${c.find((x) => x.s.id === best.id)!.no}` };
    const same = bySha.find((x) => x.sha256 && q.shas.includes(x.sha256)); if (same?.shipment_id && !bl) return { id: same.shipment_id, how: 'A paper here is already on this file' };
    return null;
  });
  const ids = [...new Set(picks.flatMap((p) => (p ? [p.id] : [])))];
  const full = await list(ids, (v) => sb.from('shipments').select('*, customers(name), containers(container_no, archived)').in('id', v));
  return qs.map((q, i) => {
    const s = full.find((x) => x.id === picks[i]?.id);
    const onFile = Object.fromEntries(bySha.filter((x) => q.shas.includes(x.sha256!)).map((x) => [x.sha256!, { id: x.shipment_id!, file_ref: (x.shipments as unknown as { file_ref: string }).file_ref }]));
    if (!s) return { match: null, onFile };
    const values: Record<string, string> = {};
    for (const k of FIELDS) { const v = s[k]; if (v == null || v === '' || (Array.isArray(v) && !v.length)) continue; values[k] = Array.isArray(v) ? v.join(', ') : k === 'delivered_at' ? String(v).slice(0, 10) : String(v); }
    return { onFile, match: { id: s.id, file_ref: s.file_ref, customer_id: s.customer_id, customer: (s.customers as { name: string } | null)?.name ?? '', service: s.service_type, status: s.status, officer: s.assigned_officer_id, values, how: picks[i]!.how,
      containers: (s.containers as { container_no: string; archived: boolean }[]).filter((c) => !c.archived).map((c) => c.container_no) } };
  });
}

/** The officer who handled this customer's last file. */
export async function usualOfficer(customerId: string): Promise<string | null> {
  await requireMe();
  const { data } = await db().from('shipments').select('assigned_officer_id, profiles!shipments_assigned_officer_id_fkey(active)').eq('customer_id', customerId).eq('archived', false).not('assigned_officer_id', 'is', null).order('created_at', { ascending: false }).limit(1).maybeSingle();
  return (data?.profiles as unknown as { active: boolean } | null)?.active ? data!.assigned_officer_id : null;
}

export interface SavePayload {
  shipment_id?: string; customer_id?: string; new_customer?: string; alias?: string; service_type: string;
  file: Record<string, string>; containers: { container_no: string; size_type: string | null; seal_no: string | null }[];
  documents: { doc_type: string; file_path: string | null; file_name: string; file_size: number; sha256: string; extracted: Json }[];
  payment?: { payee: string; payee_type: string; amount: number; currency: string; document: number; consequence: string };
}
export type Saved = { id: string; file_ref: string; documents: number; already_there: number; containers: number; payment: string | null };

/** Saves one checked group: the file, its containers, its papers and the draft payment all together, or nothing. */
export async function saveIntake(p: SavePayload): Promise<{ saved?: Saved; error?: string }> {
  const me = await requireMe();
  if (!canWork(me.profile.role, 'open_file')) return { error: 'Your role cannot open files. Add papers in the Documents part of a file.' };
  if (p.documents.some((d) => !(ENUMS.docType as readonly string[]).includes(d.doc_type) || (d.file_path !== null && !/^intake\/[0-9a-f-]{36}-[\w.\-]+$/.test(d.file_path)))) return { error: 'One of the papers was not uploaded properly. Try again.' };
  if (p.documents.some((d) => d.file_path === null && !d.sha256)) return { error: 'One of the papers was not uploaded properly. Try again.' };
  const file: Record<string, Json> = {};
  for (const [k, v] of Object.entries(p.file)) if (v.trim()) file[k] = k === 'hs_codes' ? v.split(/[\s,;]+/).filter(Boolean) : /^(packages|weight_kg)$/.test(k) ? Number(v.replace(/,/g, '')) : v.trim();
  if (Object.values(file).some((v) => typeof v === 'number' && !(v >= 0))) return { error: 'Packages and weight must be numbers.' };
  const today = new Date().toISOString().slice(0, 10);
  const wrong = ['ata', 'pre_alert_on', 'permits_applied_on', 'permits_approved_on', 'boe_submitted_on', 'boe_assessed_on', 'duty_paid_on', 'cleared_on', 'delivered_at'].find((k) => typeof file[k] === 'string' && (file[k] as string).slice(0, 10) > today);
  if (wrong) return { error: `“${wrong.replace(/_(on|at)$/, '').replace(/_/g, ' ')}” is in the future. Check the date on the paper.` };
  const sb = db();
  // Two shipments of one new customer in the same folder: the first save adds the customer, the second uses it.
  const same = !p.shipment_id && !p.customer_id && p.new_customer
    ? sameCustomer(p.new_customer, await every((a, b) => sb.from('customers').select('id, name, aliases').eq('archived', false).order('id').range(a, b))) : undefined;
  const { data, error } = await sb.rpc('intake_save', { p: { ...p, ...(same ? { customer_id: same.id, new_customer: undefined } : {}), file } as unknown as Json });
  if (error) return { error: friendly(error) };
  return { saved: data as unknown as Saved };
}
