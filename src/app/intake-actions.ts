'use server';
import { requireMe } from '@/lib/auth';
import { friendly } from '@/lib/action';
import { canSeePrices, canWork } from '@/lib/roles';
import { db } from '@/lib/supabase/server';
import type { Json } from '@/lib/database.types';
import { ENUMS } from '@/lib/constants';
import { every } from '@/lib/data';
import { sameCustomer } from '@/lib/intake/match';

/** The fields a folder can fill, with the name shown to the employee. */
export interface Existing { id: string; file_ref: string; customer_id: string; customer: string; service: string; status: string; officer: string | null; values: Record<string, string>; containers: string[]; how: string }
export interface Question { refs: string[]; bl?: string; declaration?: string; containers: string[]; shas: string[]; fixed?: string }
export interface Answer { match: Existing | null; onFile: Record<string, { id: string; file_ref: string }> }

const FIELDS = ['register_no', 'mode', 'regime', 'bl_or_awb_no', 'shipping_line_or_airline', 'vessel_or_flight', 'voyage', 'port_of_loading', 'port_of_discharge', 'etd', 'eta', 'ata', 'shipper', 'cargo_description', 'hs_codes', 'packages', 'weight_kg', 'declaration_no', 'permit_agencies',
  'pre_alert_on', 'permits_applied_on', 'permits_approved_on', 'boe_submitted_on', 'boe_assessed_on', 'duty_paid_on', 'cleared_on', 'delivered_at'] as const;

type Me = Awaited<ReturnType<typeof requireMe>>;
/** Files and customers. A Field Clerk gets the same rows without the amounts. */
const filesFor = (me: Me) => (canSeePrices(me.profile.role) ? db().from('shipments').select('*') : db().rpc('field_files').select('*'));
const customersFor = (me: Me) => (canSeePrices(me.profile.role) ? db().from('customers').select('id, name, aliases') : db().rpc('field_customers').select('id, name, aliases'));

/** Looks for the open file each group of papers belongs to, and for papers that are already in the system. */
export async function matchShipments(questions: Question[]): Promise<Answer[]> {
  const me = await requireMe(), sb = db();
  const qs = questions.slice(0, 200);
  const norm = (v?: string) => v?.toUpperCase().trim();
  const bls = [...new Set(qs.flatMap((q) => (q.bl ? [norm(q.bl)!, `MAEU${norm(q.bl)}`] : [])))];
  const list = async <T,>(values: string[], run: (v: string[]) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>) => {
    const out: T[] = [];
    for (let i = 0; i < values.length; i += 100) { const { data, error } = await run(values.slice(i, i + 100)); if (error) throw new Error(`Database: ${error.message}`); out.push(...(data ?? [])); }
    return out;
  };
  const [byRef, byBl, byBoe, boxRows, shaRows] = await Promise.all([
    list([...new Set(qs.flatMap((q) => q.refs))], (v) => filesFor(me).eq('archived', false).in('file_ref', v)),
    list(bls, (v) => filesFor(me).eq('archived', false).in('bl_or_awb_no', v)),
    list([...new Set(qs.flatMap((q) => (q.declaration ? [q.declaration] : [])))], (v) => filesFor(me).eq('archived', false).in('declaration_no', v)),
    list([...new Set(qs.flatMap((q) => q.containers))], (v) => sb.from('containers').select('container_no, shipment_id').eq('archived', false).in('container_no', v)),
    list([...new Set(qs.flatMap((q) => q.shas))], (v) => sb.from('documents').select('sha256, shipment_id').eq('archived', false).in('sha256', v)),
  ]);
  type S = (typeof byRef)[number];
  const others = [...new Set([...boxRows, ...shaRows].flatMap((x) => (x.shipment_id ? [x.shipment_id] : [])))];
  const known = new Map((await list(others, (v) => filesFor(me).eq('archived', false).in('id', v))).map((f) => [f.id, f]));
  const byBox = boxRows.flatMap((x) => { const s = known.get(x.shipment_id); return s ? [{ container_no: x.container_no, s }] : []; });
  const bySha = shaRows.flatMap((x) => { const s = known.get(x.shipment_id ?? ''); return s ? [{ sha256: x.sha256, shipment_id: s.id, file_ref: s.file_ref }] : []; });
  const newest = (l: S[]) => [...l].sort((a, b) => Number(a.status === 'Closed') - Number(b.status === 'Closed') || b.created_at.localeCompare(a.created_at))[0];
  const picks = qs.map((q) => {
    if (q.fixed) return { id: q.fixed, how: 'You chose this file' };
    const bl = norm(q.bl);
    const ref = byRef.find((s) => q.refs.includes(s.file_ref)); if (ref) return { id: ref.id, how: `File number ${ref.file_ref}` };
    const b = bl && newest(byBl.filter((s) => s.bl_or_awb_no === bl || s.bl_or_awb_no === `MAEU${bl}`)); if (b) return { id: b.id, how: `Same BL / AWB ${bl}` };
    const d = q.declaration && newest(byBoe.filter((s) => s.declaration_no === q.declaration)); if (d) return { id: d.id, how: `Same declaration ${q.declaration}` };
    // Containers are used again and again: only a file still being worked on counts, and never one with another BL.
    const c = byBox.filter((x) => q.containers.includes(x.container_no)).map((x) => ({ s: x.s, no: x.container_no })).filter((x) => !['Invoiced', 'Closed'].includes(x.s.status) && !(bl && x.s.bl_or_awb_no && x.s.bl_or_awb_no !== bl));
    const best = newest(c.map((x) => x.s)); if (best) return { id: best.id, how: `Same container ${c.find((x) => x.s.id === best.id)!.no}` };
    const same = bySha.find((x) => x.sha256 && q.shas.includes(x.sha256)); if (same?.shipment_id && !bl) return { id: same.shipment_id, how: 'A paper here is already on this file' };
    return null;
  });
  const ids = [...new Set(picks.flatMap((p) => (p ? [p.id] : [])))];
  const full = await list(ids, (v) => filesFor(me).in('id', v));
  const [names, boxes] = await Promise.all([
    list([...new Set(full.map((s) => s.customer_id))], (v) => customersFor(me).in('id', v)),
    list(ids, (v) => sb.from('containers').select('container_no, shipment_id').eq('archived', false).in('shipment_id', v)),
  ]);
  return qs.map((q, i) => {
    const s = full.find((x) => x.id === picks[i]?.id);
    const onFile = Object.fromEntries(bySha.filter((x) => q.shas.includes(x.sha256!)).map((x) => [x.sha256!, { id: x.shipment_id!, file_ref: x.file_ref }]));
    if (!s) return { match: null, onFile };
    const values: Record<string, string> = {};
    for (const k of FIELDS) { const v = s[k]; if (v == null || v === '' || (Array.isArray(v) && !v.length)) continue; values[k] = Array.isArray(v) ? v.join(', ') : k === 'delivered_at' ? String(v).slice(0, 10) : String(v); }
    return { onFile, match: { id: s.id, file_ref: s.file_ref, customer_id: s.customer_id, customer: names.find((c) => c.id === s.customer_id)?.name ?? '', service: s.service_type, status: s.status, officer: s.assigned_officer_id, values, how: picks[i]!.how,
      containers: boxes.filter((c) => c.shipment_id === s.id).map((c) => c.container_no) } };
  });
}

/** The officer who handled this customer's last file. */
export async function usualOfficer(customerId: string): Promise<string | null> {
  const me = await requireMe();
  const { data } = await filesFor(me).eq('customer_id', customerId).eq('archived', false).not('assigned_officer_id', 'is', null).order('created_at', { ascending: false }).limit(1).maybeSingle();
  if (!data?.assigned_officer_id) return null;
  const { data: who } = await db().from('profiles').select('active').eq('id', data.assigned_officer_id).maybeSingle();
  return who?.active ? data.assigned_officer_id : null;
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
  if (!canWork(me.profile.role, 'drop')) return { error: 'Your role can only read.' };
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
    ? sameCustomer(p.new_customer, await every((a, b) => customersFor(me).eq('archived', false).order('id').range(a, b))) : undefined;
  const { data, error } = await sb.rpc('intake_save', { p: { ...p, ...(same ? { customer_id: same.id, new_customer: undefined } : {}), file } as unknown as Json });
  if (error) return { error: friendly(error) };
  return { saved: data as unknown as Saved };
}
