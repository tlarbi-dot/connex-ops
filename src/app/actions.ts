'use server';

import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { randomBytes } from 'crypto';
import { db } from '@/lib/supabase/server';
import { adminDb } from '@/lib/supabase/admin';
import { requireMe } from '@/lib/auth';
import { approves, canFill, canPay, canSeeForecast, canSeePrices, canWork, homeOf, canSetLimits, isManager } from '@/lib/roles';
import { act, backPath, bool, date, dateTime, file, files, friendly, go, num, oneOf, str, type Err, type SB } from '@/lib/action';
import type { Uploaded } from '@/lib/upload';
import { every, isId, loadSettings } from '@/lib/data';
import { BOE_STATUSES, ENUMS, costName, PERMIT_STATUSES, CURRENCIES, STAGES, WAITING_ON, type Stage } from '@/lib/constants';
import { FEES, billing, cents, invoiceParts } from '@/lib/billing';
import { CHARGES } from '@/lib/forecast';
import { boxLabel, gateOf, ICUMS_BOXES, type IcumsBox } from '@/lib/icums';
import { sameCustomer } from '@/lib/intake/match';
import { CONDITIONS, MAX_ITEMS, MAX_PRINT, type Item } from '@/lib/waybill/parts';
import type { Json, TablesInsert, TablesUpdate } from '@/lib/database.types';

const stored = (u: Uploaded) => ({ file_path: u.path, file_name: u.name, file_size: u.size, sha256: u.sha256 || null });

/** The currency of a record and its rate. Without a rate the database takes the one in Settings. */
const inCurrency = (fd: FormData) => ({ currency: oneOf(fd, 'currency', CURRENCIES) ?? 'GHS', fx_rate: num(fd, 'fx_rate') ?? 0 });

/** Records an uploaded file as a document and returns its id. */
async function saveDocument(sb: SB, shipmentId: string | null, u: Uploaded, docType: TablesInsert<'documents'>['doc_type'], me: string) {
  const { data, error } = await sb.from('documents').insert({
    shipment_id: shipmentId, doc_type: docType, ...stored(u), uploaded_by: me, received_at: new Date().toISOString(), status: 'Received',
  }).select('id').single();
  return error ? { error } : { id: data.id };
}

/** A moment that already happened: what was typed, or null for now. */
function past(fd: FormData, k: string): string | null {
  const at = dateTime(fd, k);
  if (at && Date.parse(at) > Date.now() + 5 * 60_000) go(backPath(fd), 'err', 'That time is still to come. Check the date.');
  return at;
}

/** Saves photos on a file under a name that says what they show, and returns their ids. A paper the file still waits for is filled in. */
async function savePhotos(sb: SB, shipmentId: string, photos: Uploaded[], type: TablesInsert<'documents'>['doc_type'], title: string, me: string): Promise<{ error: Err; ids: string[] }> {
  const ids: string[] = [];
  for (const [i, f] of photos.entries()) {
    const ext = /\.\w{1,5}$/.exec(f.name)?.[0] ?? '';
    const named = { ...f, name: `${title}${photos.length > 1 ? ` ${i + 1}` : ''}${ext}` };
    if (type !== 'Other') {
      const { data: wanted } = await sb.from('documents').select('id').eq('shipment_id', shipmentId).eq('doc_type', type).eq('status', 'Missing').is('file_path', null).eq('archived', false).limit(1).maybeSingle();
      if (wanted) {
        const { error } = await sb.from('documents').update({ ...stored(named), uploaded_by: me, received_at: new Date().toISOString(), status: 'Received' }).eq('id', wanted.id);
        if (error) return { error, ids };
        ids.push(wanted.id); continue;
      }
    }
    const r = await saveDocument(sb, shipmentId, named, type, me);
    if (r.error) return { error: r.error, ids };
    ids.push(r.id!);
  }
  return { error: null, ids };
}

/** What to tell somebody whose change went to the waiting list instead of being used at once. */
const waits = (what: string, until: string) => ({ ok: `${what} is above your limit, so it now waits for approval. ${until}` });
/** A quote above the limit is kept as a request while the file keeps its old quote. */
async function quoteWaits(sb: SB, id: string, quoted: number | null) {
  if (quoted == null) return null;
  const { data } = await sb.from('limit_requests').select('new_value').eq('shipment_id', id).eq('kind', 'Quote').eq('status', 'Waiting').maybeSingle();
  return data && Number((data.new_value as { quoted_amount?: number }).quoted_amount) === quoted ? waits('File saved, but this discount', 'Until then the old quote stays.') : null;
}

// ── Auth ──────────────────────────────────────────────────────────────────
export async function login(fd: FormData) {
  const email = str(fd, 'email')?.toLowerCase();
  const password = str(fd, 'password');
  if (!email || !password) go('/login', 'err', 'Enter your email and password.');
  const sb = db();
  const { data: auth, error } = await sb.auth.signInWithPassword({ email, password });
  if (error) go('/login', 'err', 'Wrong email or password.');
  const { data: p } = await sb.from('profiles').select('active, archived, role').eq('user_id', auth.user.id).maybeSingle();
  if (!p || !p.active || p.archived) {
    await sb.auth.signOut();
    go('/login', 'err', 'Your account is not active yet. Ask the Operations Manager to activate it.');
  }
  const { data: step } = await sb.rpc('sign_in_step');
  if (step !== 'ok') redirect('/login/code');
  redirect(homeOf(p.role));
}

export async function logout() {
  await db().auth.signOut();
  redirect('/login');
}

export async function changePassword(fd: FormData) {
  const pw = str(fd, 'password');
  if (!pw || pw.length < 10) go('/account', 'err', 'Use at least 10 characters.');
  if (pw !== str(fd, 'confirm')) go('/account', 'err', 'The two passwords do not match.');
  const { error } = await db().auth.updateUser({ password: pw, data: { must_change_password: false } });
  if (error) go('/account', 'err', error.message);
  go('/account', 'ok', 'Password changed.');
}

export async function updateMyProfile(fd: FormData) {
  const me = await requireMe();
  await act(fd, '/account', 'Saved.', async (sb) => (await sb.from('profiles').update({ full_name: str(fd, 'full_name') ?? me.profile.full_name, phone: str(fd, 'phone') }).eq('id', me.profile.id)).error);
}

// ── Shipments ─────────────────────────────────────────────────────────────
const TEXT = ['register_no', 'bl_or_awb_no', 'shipping_line_or_airline', 'vessel_or_flight', 'voyage', 'port_of_loading', 'port_of_discharge', 'cargo_description', 'declaration_no', 'do_no',
  'assigned_officer_id', 'desk_lead_id', 'shipper', 'container_spec', 'permit_agencies', 'regime', 'register_remarks',
  'delay_cargo', 'delay_permits', 'delay_customs', 'delay_line', 'delay_terminal', 'delay_clearance', 'delay_money'] as const;
const NUMBERS = ['packages', 'weight_kg', 'cif_value', 'quoted_amount', 'estimated_cost', 'free_days', 'truck_delay_days'] as const;
const DATES = ['eta', 'ata', 'etd', 'pre_alert_on', 'opened_on', 'permits_applied_on', 'permits_approved_on', 'exemption_applied_on', 'exemption_approved_on', 'boe_submitted_on', 'boe_assessed_on',
  'duty_paid_on', 'line_requested_on', 'line_paid_on', 'do_requested_on', 'do_valid_until', 'ucl_on', 'ucl_cleared_on', 'terminal_requested_on', 'terminal_paid_on', 'trucks_requested_on', 'trucks_received_on', 'cleared_on', 'delivered_at', 'invoiced_at', 'invoice_sent_on', 'operation_date', 'closed_at'] as const;
const STAMPS = new Set(['delivered_at', 'invoiced_at', 'closed_at']);

/** The note and the file that explain a status change. The database keeps them in the status history. */
async function proof(sb: SB, fd: FormData, id: string, me: string) {
  const f = file(fd, 'evidence');
  let doc: string | null = null;
  if (f) {
    const r = await saveDocument(sb, id, f, oneOf(fd, 'evidence_type', ENUMS.docType) ?? 'Other', me);
    if (r.error) return { error: r.error };
    doc = r.id!;
  }
  return { patch: { status_note: str(fd, 'note')?.slice(0, 1000) ?? null, status_evidence_id: doc } };
}

/** Only the boxes that are on the form are changed, so each desk can save its own part. */
function shipmentFields(fd: FormData): TablesUpdate<'shipments'> {
  const out: Record<string, unknown> = {};
  for (const k of TEXT) if (fd.has(k)) out[k] = str(fd, k);
  for (const k of NUMBERS) if (fd.has(k)) out[k] = num(fd, k);
  // A stage date that did not change keeps its exact time.
  for (const k of DATES) if (fd.has(k) && !(STAMPS.has(k) && date(fd, k) === str(fd, `was_${k}`))) out[k] = date(fd, k);
  // A plain import or export has no special regime: its service says it already.
  if (out.regime && out.regime === (str(fd, 'service_type') ?? str(fd, 'of_service'))) out.regime = null;
  if (fd.has('mode')) out.mode = oneOf(fd, 'mode', ENUMS.mode);
  if (fd.has('currency')) Object.assign(out, inCurrency(fd));
  if (fd.has('hs_codes')) out.hs_codes = (str(fd, 'hs_codes') ?? '').split(/[\s,;]+/).filter(Boolean);
  // Only there when somebody changed a permit. The database checks it and sets the dates of the file.
  if (fd.has('permits')) try { out.permits = JSON.parse(str(fd, 'permits') ?? '[]'); } catch { /* not from the form: leave the permits as they are */ }
  if (fd.has('permit_status')) out.permit_status = oneOf(fd, 'permit_status', PERMIT_STATUSES);
  if (fd.has('exemption_status')) out.exemption_status = oneOf(fd, 'exemption_status', PERMIT_STATUSES);
  if (fd.has('boe_status')) out.boe_status = oneOf(fd, 'boe_status', BOE_STATUSES);
  return out as TablesUpdate<'shipments'>;
}

/** The file that already has this Shipment ID, shown while it is typed. Archived files keep theirs. */
export async function findShipmentId(no: string): Promise<{ id: string; file_ref: string } | null> {
  await requireMe();
  const v = no.replace(/\s/g, '').toUpperCase();
  if (!v) return null;
  return (await db().from('shipments').select('id, file_ref').eq('register_no', v).maybeSingle()).data;
}

/** Other files with the same BL / AWB, shown while a new file is typed in. */
export async function findSameBl(bl: string): Promise<{ id: string; file_ref: string; customer: string; status: string }[]> {
  await requireMe();
  const v = bl.trim().toUpperCase().replace(/\s+/g, ' ');
  if (v.length < 5) return [];
  const { data } = await db().from('shipment_facts').select('id, file_ref, customer_name, status').eq('bl_or_awb_no', v).limit(5);
  return (data ?? []).map((s) => ({ id: s.id!, file_ref: s.file_ref!, customer: s.customer_name!, status: s.status! }));
}

export async function createShipment(fd: FormData) {
  await requireMe();
  const customer = str(fd, 'customer_id');
  const service = oneOf(fd, 'service_type', ENUMS.service);
  if (!customer || !service) go('/shipments/new', 'err', 'Choose the customer and the service.');
  if (!str(fd, 'register_no')) go('/shipments/new', 'err', 'Type the Shipment ID of this file.');
  if (!str(fd, 'assigned_officer_id')) go('/shipments/new', 'err', 'Choose the officer who handles this file.');
  const { data, error } = await db().from('shipments')
    .insert({ ...shipmentFields(fd), customer_id: customer, service_type: service, file_ref: '' as string, next_action: str(fd, 'next_action'), next_action_due: dateTime(fd, 'next_action_due'), next_action_owner_id: str(fd, 'next_action') ? str(fd, 'assigned_officer_id') : null } as TablesInsert<'shipments'>)
    .select('id, file_ref').single();
  if (error) go('/shipments/new', 'err', friendly(error));
  if (await quoteWaits(db(), data.id, num(fd, 'quoted_amount'))) go(`/shipments/${data.id}`, 'ok', `File ${data.file_ref} opened. The discount on the quote is above your limit, so the quote waits for approval.`);
  go(`/shipments/${data.id}`, 'ok', `File ${data.file_ref} opened.`);
}

export async function updateShipment(fd: FormData) {
  const me = await requireMe();
  const id = str(fd, 'id')!;
  await act(fd, `/shipments/${id}`, 'File updated.', async (sb) => {
    const why = await proof(sb, fd, id, me.profile.id);
    if ('error' in why) return why.error;
    const e = (await sb.from('shipments').update({ ...shipmentFields(fd), ...why.patch }).eq('id', id)).error;
    return e ?? quoteWaits(sb, id, num(fd, 'quoted_amount'));
  });
}

/** Saves the boxes somebody ticked after comparing the file with ICUMS, and the containers it did not have yet. */
export async function saveIcums(fd: FormData) {
  const me = await requireMe(), role = me.profile.role, id = str(fd, 'id')!;
  const use = ICUMS_BOXES.filter(([k]) => fd.getAll('use').includes(k) && canFill(role, k)), shown = (k: string) => String(fd.get(k) ?? '');
  const boxes = fd.getAll('box').map((b) => String(b).split('|')).filter(([no]) => /^[A-Z]{4}\d{7}$/.test(no ?? ''));
  await act(fd, `/shipments/${id}?tab=details`, 'The ICUMS status is saved. Nothing else was changed.', async (sb) => {
    const { data: now, error } = await sb.from('shipments').select('*').eq('id', id).maybeSingle();
    if (error || !now) return error ?? { message: 'This file was not found.' };
    // Somebody else saved the file while this person was comparing.
    const moved = use.filter(([k]) => { const v = String(now[k as IcumsBox] ?? ''); return (STAMPS.has(k) ? v.slice(0, 10) : v) !== shown(`was_${k}`); });
    if (moved.length) return { message: `Somebody changed ${moved.map((b) => b[1]).join(', ')} in the meantime. Nothing was saved. Check ICUMS again.` };
    const patch: Record<string, unknown> = {};
    for (const [k, , kind] of use) patch[k] = kind === 'date' ? date(fd, `new_${k}`) : kind === 'number' ? num(fd, `new_${k}`) : str(fd, `new_${k}`)?.slice(0, 120) ?? null;
    if (canFill(role, 'icums_status')) {
      Object.assign(patch, { icums_status: str(fd, 'icums_status')?.slice(0, 120) ?? null, icums_checked_at: new Date().toISOString() });
      if (use.length) patch.status_note = `From ICUMS: ${use.map((b) => boxLabel(b[0], gateOf(now))).join(', ')}`;
      const e = (await sb.from('shipments').update(patch as TablesUpdate<'shipments'>).eq('id', id)).error;
      if (e) return e;
    }
    const filled = use.length ? `${use.length} box${use.length > 1 ? 'es' : ''} filled from ICUMS` : '';
    if (boxes.length) {
      const e = (await sb.from('containers').insert(boxes.map(([no, size, seal]) => ({ shipment_id: id, container_no: no!, size_type: size || null, seal_no: seal || null })))).error;
      if (e) return { message: `${filled ? `${filled}, but the` : 'The'} containers were not added: ${friendly(e)}` };
    }
    const added = boxes.length ? `${boxes.length} container${boxes.length > 1 ? 's' : ''} added` : '';
    if (filled || added) return { ok: `${[filled, added].filter(Boolean).join(', ')}.` };
  });
}

// ── Working steps ─────────────────────────────────────────────────────────
/** Start, finish (with a date), undo or skip one step. Finishing fills the date on the file; the database moves the stage. */
export async function stepAction(fd: FormData) {
  const me = await requireMe();
  const id = str(fd, 'id')!, step = str(fd, 'step')!, todo = str(fd, 'do');
  const said = todo === 'start' ? 'Started. The clock is running.' : todo === 'skip' ? 'Marked as not needed.' : todo === 'undo' ? 'Step opened again.' : 'Step done.';
  await act(fd, `/shipments/${id}?tab=steps`, said, async (sb) => {
    if (todo === 'start') return (await sb.from('shipment_steps').upsert({ shipment_id: id, step, started_at: new Date().toISOString(), skipped: false }, { onConflict: 'shipment_id,step' })).error;
    if (todo === 'skip') return (await sb.from('shipment_steps').upsert({ shipment_id: id, step, skipped: true, note: str(fd, 'note') }, { onConflict: 'shipment_id,step' })).error;
    const { data: w, error } = await sb.from('work_steps').select('key, date_column').eq('key', step).single();
    if (error) return error;
    if (!(DATES as readonly string[]).includes(w.date_column)) return { message: 'This step cannot be recorded here.' };
    const today = new Date().toISOString();
    const day = date(fd, 'date');
    if (day && day > today.slice(0, 10)) return { message: 'A step cannot be finished in the future. Check the date.' };
    const value = todo === 'undo' ? null : STAMPS.has(w.date_column) && (!day || day === today.slice(0, 10)) ? today : day ?? today.slice(0, 10);
    if (todo === 'undo') { const e = (await sb.from('shipment_steps').update({ skipped: false }).eq('shipment_id', id).eq('step', step)).error; if (e) return e; }
    const why = await proof(sb, fd, id, me.profile.id);
    if ('error' in why) return why.error;
    const e = (await sb.from('shipments').update({ [w.date_column]: value, ...why.patch } as TablesUpdate<'shipments'>).eq('id', id)).error;
    // Not every step moves the file, so the note is kept with the step as well.
    if (e || !why.patch.status_note) return e;
    return (await sb.from('shipment_steps').update({ note: why.patch.status_note }).eq('shipment_id', id).eq('step', step)).error;
  });
}

export async function setWaiting(fd: FormData) {
  const id = str(fd, 'id')!, on = oneOf(fd, 'waiting_on', WAITING_ON);
  await act(fd, `/shipments/${id}`, on ? `Marked as waiting on ${on.toLowerCase()}.` : 'No longer waiting.', async (sb) =>
    (await sb.from('shipments').update({ waiting_on: on, blocked_reason: on ? str(fd, 'blocked_reason') : null }).eq('id', id)).error);
}

export async function addComment(fd: FormData) {
  const me = await requireMe();
  const id = str(fd, 'id')!, body = str(fd, 'body');
  if (!body) go(backPath(fd, `/shipments/${id}?tab=activity`), 'err', 'Write a comment first.');
  await act(fd, `/shipments/${id}?tab=activity`, 'Comment added.', async (sb) => (await sb.from('comments').insert({ shipment_id: id, body: body.slice(0, 4000), desk: me.profile.desk })).error);
}

/** The same change on many files at once, from the Shipments list. */
export async function bulkUpdate(fd: FormData) {
  const ids = fd.getAll('ids').map(String).filter(isId).slice(0, 200);
  if (!ids.length) go(backPath(fd, '/shipments'), 'err', 'Tick at least one file.');
  const patch: TablesUpdate<'shipments'> = {};
  const officer = str(fd, 'bulk_officer');
  if (officer) patch.assigned_officer_id = officer;
  const lead = str(fd, 'bulk_lead');
  if (lead) patch.desk_lead_id = lead;
  const next = str(fd, 'bulk_next');
  if (next) patch.next_action_owner_id = next;
  for (const k of ['eta', 'ata', 'trucks_requested_on', 'trucks_received_on', 'operation_date'] as const) if (str(fd, 'bulk_field') === k && date(fd, 'bulk_date')) patch[k] = date(fd, 'bulk_date');
  if (!Object.keys(patch).length) go(backPath(fd, '/shipments'), 'err', 'Choose an officer, a desk lead, a person for the next action or a date to set.');
  await act(fd, '/shipments', `${ids.length} file${ids.length > 1 ? 's' : ''} updated.`, async (sb) => (await sb.from('shipments').update(patch).in('id', ids)).error);
}

export async function updateNextAction(fd: FormData) {
  const id = str(fd, 'id')!;
  await act(fd, `/shipments/${id}`, 'Next action saved.', async (sb) => (await sb.from('shipments').update({
    next_action: str(fd, 'next_action'), next_action_owner_id: str(fd, 'next_action_owner_id'),
    next_action_due: dateTime(fd, 'next_action_due'), delay_reason: str(fd, 'delay_reason'),
  }).eq('id', id)).error);
}

export async function advanceShipment(fd: FormData) {
  const me = await requireMe();
  const id = str(fd, 'id')!;
  const status = oneOf(fd, 'status', STAGES) as Stage | null;
  if (!status) go(backPath(fd, `/shipments/${id}`), 'err', 'Choose the stage.');
  await act(fd, `/shipments/${id}`, `Moved to ${status}.`, async (sb) => {
    const why = await proof(sb, fd, id, me.profile.id);
    if ('error' in why) return why.error;
    return (await sb.rpc('advance_shipment', { p_shipment_id: id, p_status: status, p_note: why.patch.status_note ?? undefined, p_evidence_file_id: why.patch.status_evidence_id ?? str(fd, 'evidence_file_id') ?? undefined })).error;
  });
}

export async function archiveShipment(fd: FormData) {
  const id = str(fd, 'id')!;
  await act(fd, '/shipments', 'File archived.', async (sb) => (await sb.from('shipments').update({ archived: true }).eq('id', id)).error);
}

// ── Containers ────────────────────────────────────────────────────────────
export async function addContainer(fd: FormData) {
  const sid = str(fd, 'shipment_id')!;
  const nos = (str(fd, 'container_no') ?? '').split(/[\s,;]+/).filter(Boolean);
  if (!nos.length) go(backPath(fd), 'err', 'Enter at least one container number.');
  await act(fd, `/shipments/${sid}?tab=containers`, `${nos.length} container${nos.length > 1 ? 's' : ''} added.`, async (sb) =>
    (await sb.from('containers').insert(nos.map((n) => ({
      shipment_id: sid, container_no: n, size_type: str(fd, 'size_type'), seal_no: nos.length === 1 ? str(fd, 'seal_no') : null,
      discharge_date: date(fd, 'discharge_date'), free_days: num(fd, 'free_days'),
    })))).error);
}

export async function updateContainer(fd: FormData) {
  const id = str(fd, 'id')!;
  await act(fd, '/dashboard', 'Container updated.', async (sb) => (await sb.from('containers').update({
    size_type: str(fd, 'size_type'), seal_no: str(fd, 'seal_no'), discharge_date: date(fd, 'discharge_date'), free_days: num(fd, 'free_days'),
    released_at: dateTime(fd, 'released_at'), gated_out_at: dateTime(fd, 'gated_out_at'), empty_return_due: date(fd, 'empty_return_due'),
    empty_returned_at: dateTime(fd, 'empty_returned_at'), demurrage_cost: num(fd, 'demurrage_cost'), detention_cost: num(fd, 'detention_cost'),
  }).eq('id', id)).error);
}

/** One press on the phone: the container left the port, or the empty box is back. Only the first press counts. */
export async function containerStep(fd: FormData) {
  const me = await requireMe();
  const id = str(fd, 'id')!, sid = str(fd, 'shipment_id')!, empty = fd.get('step') === 'empty';
  const column = empty ? 'empty_returned_at' : 'gated_out_at', at = past(fd, 'at') ?? new Date().toISOString();
  await act(fd, `/field/${sid}`, empty ? 'Empty container returned.' : 'Container left the port.', async (sb) => {
    const { data: c, error } = await sb.from('containers').update({ [column]: at } as TablesUpdate<'containers'>).eq('id', id).is(column, null).select('container_no, shipment_id').maybeSingle();
    if (error) return error;
    if (!c) return { message: 'Somebody already recorded this.' };
    return (await savePhotos(sb, c.shipment_id, files(fd, 'photos'), 'Other', `${c.container_no} ${empty ? 'empty returned' : 'left the port'}`, me.profile.id)).error;
  });
}

// ── Documents ─────────────────────────────────────────────────────────────
export async function addDocument(fd: FormData) {
  const me = await requireMe();
  const sid = str(fd, 'shipment_id');
  const type = oneOf(fd, 'doc_type', ENUMS.docType);
  if (!type) go(backPath(fd), 'err', 'Choose the document type.');
  await act(fd, `/shipments/${sid}?tab=documents`, 'Document saved.', async (sb) => {
    const f = file(fd, 'file');
    const status = f ? 'Received' : oneOf(fd, 'status', ENUMS.docStatus) ?? 'Missing';
    return (await sb.from('documents').insert({
      shipment_id: sid, doc_type: type, is_original: bool(fd, 'is_original'), ...(f ? stored(f) : {}), status,
      received_at: status === 'Missing' ? null : new Date().toISOString(), uploaded_by: f ? me.profile.id : null,
    })).error;
  });
}

/** Photos taken in the field: one press for several pages. */
export async function addPhotos(fd: FormData) {
  const me = await requireMe();
  const sid = str(fd, 'shipment_id')!, type = oneOf(fd, 'doc_type', ENUMS.docType) ?? 'Other', photos = files(fd, 'photos');
  if (!photos.length) go(backPath(fd), 'err', 'Take or choose a photo first.');
  await act(fd, `/field/${sid}`, photos.length > 1 ? `${photos.length} photos saved.` : 'Photo saved.', async (sb) =>
    (await savePhotos(sb, sid, photos, type, str(fd, 'about')?.slice(0, 80) ?? (type === 'Other' ? 'Photo' : type), me.profile.id)).error);
}

export async function attachFile(fd: FormData) {
  const me = await requireMe();
  const id = str(fd, 'id')!;
  const f = file(fd, 'file');
  if (!f) go(backPath(fd), 'err', 'Choose a file.');
  await act(fd, '/dashboard', 'File attached.', async (sb) => {
    const { data: doc } = await sb.from('documents').select('status').eq('id', id).single();
    return (await sb.from('documents').update({ ...stored(f), uploaded_by: me.profile.id, received_at: new Date().toISOString(), status: doc?.status === 'Missing' ? 'Received' : doc?.status }).eq('id', id)).error;
  });
}

export async function setDocumentStatus(fd: FormData) {
  const id = str(fd, 'id')!;
  const status = oneOf(fd, 'status', ENUMS.docStatus)!;
  await act(fd, '/dashboard', `Document marked ${status}.`, async (sb) => (await sb.from('documents').update({
    status, rejection_reason: status === 'Rejected' ? str(fd, 'rejection_reason') : null,
    received_at: status === 'Missing' ? null : undefined,
  }).eq('id', id)).error);
}

export async function takeDocument(fd: FormData) {
  const me = await requireMe();
  const purpose = str(fd, 'purpose');
  if (!purpose) go(backPath(fd), 'err', 'Say why you are taking the document.');
  await act(fd, '/dashboard', 'Recorded: you have the document.', async (sb) => (await sb.from('document_custody').insert({ document_id: str(fd, 'document_id')!, taken_by: me.profile.id, purpose })).error);
}

export async function returnDocument(fd: FormData) {
  await act(fd, '/dashboard', 'Document returned.', async (sb) => (await sb.from('document_custody').update({ returned_at: new Date().toISOString() }).eq('id', str(fd, 'id')!)).error);
}

// ── Handovers ─────────────────────────────────────────────────────────────
export async function createHandover(fd: FormData) {
  const me = await requireMe();
  const sid = str(fd, 'shipment_id')!;
  const items = (str(fd, 'items') ?? '').split('\n').map((s) => s.trim()).filter(Boolean);
  const checklist = items.map((item, i) => ({ item, ok: fd.get(`ok_${i}`) === 'on' || !fd.has('items_checked') }));
  const missing = checklist.filter((c) => !c.ok).map((c) => c.item);
  await act(fd, `/shipments/${sid}?tab=documents`, 'Handover recorded.', async (sb) => (await sb.from('handovers').insert({
    shipment_id: sid, from_user: me.profile.id, to_user: str(fd, 'to_user')!, checklist,
    missing_items: [str(fd, 'missing_items'), ...missing].filter(Boolean).join('; ') || null,
    correction_owner_id: str(fd, 'correction_owner_id'), resubmission_due: dateTime(fd, 'resubmission_due'),
  })).error);
}

export async function confirmHandover(fd: FormData) {
  await act(fd, '/dashboard', 'Receipt confirmed.', async (sb) => (await sb.from('handovers').update({ received_confirmed_at: new Date().toISOString() }).eq('id', str(fd, 'id')!)).error);
}

// ── Payment requests ──────────────────────────────────────────────────────
export async function createPaymentRequest(fd: FormData) {
  const me = await requireMe();
  const sid = str(fd, 'shipment_id')!;
  const amount = num(fd, 'amount');
  const payee = str(fd, 'payee');
  const payeeType = oneOf(fd, 'payee_type', ENUMS.payee);
  if (!amount || amount <= 0 || !payee || !payeeType) go(backPath(fd), 'err', 'Payee, type and amount are needed.');
  const [kind, cost] = (str(fd, 'cost') ?? '').split(/:(.*)/s);
  const category = ENUMS.cost.find((c) => c === cost);
  if (kind === 'line' ? !cost : !category) go(backPath(fd), 'err', 'Choose the cost line this payment is for.');
  const submit = fd.get('submit') === 'yes';
  await act(fd, `/shipments/${sid}?tab=money`, submit ? 'Payment request submitted for approval.' : 'Draft saved.', async (sb) => {
    let support = str(fd, 'supporting_doc_id');
    const f = file(fd, 'supporting_file');
    if (f) { const r = await saveDocument(sb, sid, f, 'Other', me.profile.id); if (r.error) return r.error; support = r.id!; }
    return (await sb.from('payment_requests').insert({
      shipment_id: sid, payee, payee_type: payeeType, amount, ...(kind === 'line' ? { cost_line_id: cost } : { cost_category: category }), ...inCurrency(fd), supporting_doc_id: support,
      deadline: dateTime(fd, 'deadline'), consequence_if_late: str(fd, 'consequence_if_late'),
      priority: oneOf(fd, 'priority', ENUMS.priority) ?? 'Routine', status: submit ? 'Submitted' : 'Draft',
    })).error;
  });
}

export async function paymentStep(fd: FormData) {
  const me = await requireMe();
  const id = str(fd, 'id')!;
  const step = str(fd, 'step');
  await act(fd, '/payments', 'Payment request updated.', async (sb) => {
    if (step === 'submit') return (await sb.from('payment_requests').update({ status: 'Submitted' }).eq('id', id)).error;
    if (step === 'approve') return (await sb.from('payment_requests').update({ status: 'Approved' }).eq('id', id)).error;
    if (step === 'reject') return (await sb.from('payment_requests').update({ status: 'Rejected', rejected_reason: str(fd, 'reason') }).eq('id', id)).error;
    if (step === 'pay') return (await sb.from('payment_requests').update({ status: 'Paid', payment_method: str(fd, 'payment_method') }).eq('id', id)).error;
    if (step === 'receipt') {
      const { data: pr } = await sb.from('payment_requests').select('shipment_id').eq('id', id).single();
      const f = file(fd, 'receipt');
      if (!f) return { message: 'Attach the receipt file.' };
      const r = await saveDocument(sb, pr?.shipment_id ?? null, f, 'Receipt', me.profile.id);
      if (r.error) return r.error;
      return (await sb.from('payment_requests').update({ status: 'Receipted', receipt_doc_id: r.id }).eq('id', id)).error;
    }
    return { message: 'Unknown step.' };
  });
}

// ── Cash advances ─────────────────────────────────────────────────────────
export async function requestCash(fd: FormData) {
  const me = await requireMe();
  const sid = str(fd, 'shipment_id')!;
  const amount = num(fd, 'amount');
  const purpose = str(fd, 'purpose');
  if (!amount || amount <= 0 || !purpose) go(backPath(fd), 'err', 'Amount and purpose are needed.');
  await act(fd, `/shipments/${sid}?tab=money`, 'Cash advance requested.', async (sb) => (await sb.from('cash_advances').insert({
    shipment_id: sid, officer_id: str(fd, 'officer_id') ?? me.profile.id, amount, purpose,
  })).error);
}

export async function cashStep(fd: FormData) {
  const me = await requireMe();
  const id = str(fd, 'id')!;
  const step = str(fd, 'step');
  await act(fd, '/cash', 'Cash advance updated.', async (sb) => {
    if (step === 'approve') return (await sb.from('cash_advances').update({ approved_by: me.profile.id }).eq('id', id)).error;
    if (step === 'issue') return (await sb.from('cash_advances').update({ status: 'Issued' }).eq('id', id)).error;
    if (step === 'retire') {
      const spent = num(fd, 'amount_spent');
      if (spent == null) return { message: 'Enter the amount spent.' };
      const { data: ca } = await sb.from('cash_advances').select('shipment_id, amount').eq('id', id).single();
      const receipts = files(fd, 'receipts');
      if (spent > 0 && !receipts.length) {
        const { count } = await sb.from('cash_advance_receipts').select('id', { count: 'exact', head: true }).eq('cash_advance_id', id).eq('archived', false);
        if (!count) return { message: 'Attach at least one receipt to retire this cash advance.' };
      }
      for (const f of receipts) {
        const r = await saveDocument(sb, ca?.shipment_id ?? null, f, 'Receipt', me.profile.id);
        if (r.error) return r.error;
        const link = await sb.from('cash_advance_receipts').insert({ cash_advance_id: id, document_id: r.id! });
        if (link.error) return link.error;
      }
      return (await sb.from('cash_advances').update({
        amount_spent: spent, balance_returned: num(fd, 'balance_returned') ?? Math.max(0, (ca?.amount ?? 0) - spent), retired_at: new Date().toISOString(),
      }).eq('id', id)).error;
    }
    return { message: 'Unknown step.' };
  });
}

// ── Costs and invoices ────────────────────────────────────────────────────
const COST_WAITS = waits('Cost saved, but keeping it as our own cost', 'Until then it counts as refunded by the customer.');

/** The boxes of a cost. Ticked = the customer refunds it; not ticked = Connex pays it. */
function costFields(fd: FormData) {
  const category = oneOf(fd, 'category', ENUMS.cost);
  if (!category) go(backPath(fd), 'err', 'Choose the cost line.');
  const estimated_amount = num(fd, 'estimated_amount'), actual_amount = num(fd, 'actual_amount'), description = str(fd, 'description');
  if (estimated_amount == null && actual_amount == null) go(backPath(fd), 'err', 'Type the expected amount, the actual amount, or both.');
  if (category === 'Other' && !description) go(backPath(fd), 'err', 'Say what this cost is for in Description.');
  return { category, ...inCurrency(fd), estimated_amount, actual_amount, description, supplier: str(fd, 'supplier'), bill_no: str(fd, 'bill_no'),
    booked_on: date(fd, 'booked_on') ?? undefined, billable_to_customer: bool(fd, 'billable_to_customer'), variance_note: str(fd, 'variance_note') };
}

export async function addCostLine(fd: FormData) {
  const sid = str(fd, 'shipment_id')!, line = costFields(fd);
  await act(fd, `/shipments/${sid}?tab=money`, `${costName(line.category)} booked.`, async (sb) => {
    const { data, error } = await sb.from('cost_lines').insert({ shipment_id: sid, ...line }).select('billable_to_customer').single();
    return error ?? (data?.billable_to_customer && !line.billable_to_customer ? COST_WAITS : null);
  });
}

export async function updateCostLine(fd: FormData) {
  const sid = str(fd, 'shipment_id')!, line = costFields(fd);
  await act(fd, `/shipments/${sid}?tab=money`, 'Cost saved.', async (sb) => {
    const { data, error } = await sb.from('cost_lines').update(line).eq('id', str(fd, 'id')!).select('billable_to_customer').maybeSingle();
    return error ?? (data?.billable_to_customer && !line.billable_to_customer ? COST_WAITS : null);
  });
}

/** Paid without a payment request, take that back, or remove a cost booked by mistake (it stays in the history). */
export async function costStep(fd: FormData) {
  const id = str(fd, 'id')!, sid = str(fd, 'shipment_id')!, step = str(fd, 'step');
  const patch: TablesUpdate<'cost_lines'> | null = step === 'pay' ? { paid_on: date(fd, 'paid_on'), paid_how: str(fd, 'paid_how') } : step === 'unpay' ? { paid_on: null } : step === 'remove' ? { archived: true } : null;
  if (!patch || (step === 'pay' && !patch.paid_on)) go(backPath(fd), 'err', 'Fill in the date it was paid.');
  await act(fd, `/shipments/${sid}?tab=money`, step === 'pay' ? 'Marked as paid.' : step === 'unpay' ? 'The payment is taken back.' : 'Cost removed from the accounts. It stays in the history.',
    async (sb) => (await sb.from('cost_lines').update(patch).eq('id', id)).error);
}

/** Our fees of a file, one by one. Their sum is the quote, so the limit on a discount works as before. */
export async function saveFees(fd: FormData) {
  await requireMe();
  const id = str(fd, 'id')!;
  const fees = [...FEES.map((n, i) => ({ n, a: num(fd, `fee_${i}`) ?? 0 })), ...[0, 1, 2].map((i) => ({ n: str(fd, `name_${i}`)?.slice(0, 80) ?? '', a: num(fd, `other_${i}`) ?? 0 }))].map((f) => ({ ...f, a: cents(f.a) })).filter((f) => f.a || (f.n && !FEES.includes(f.n)));
  await act(fd, `/shipments/${id}?tab=money`, 'Our fees are saved.', async (sb) => {
    if (!fees.length) return { message: 'Enter at least one fee.' };
    if (fees.some((f) => !f.n || f.a <= 0)) return { message: 'Every fee needs a name and an amount above zero. Nothing was changed.' };
    if (new Set(fees.map((f) => f.n.toLowerCase())).size < fees.length) return { message: 'The same fee is there twice. Nothing was changed.' };
    const e = (await sb.from('shipments').update({ fee_lines: fees }).eq('id', id)).error;
    return e ?? quoteWaits(sb, id, cents(fees.reduce((t, f) => t + f.a, 0)));
  });
}

/** The disbursement fee agreed with a customer, in %. Empty: none. */
export async function updateDisbursement(fd: FormData) {
  const id = str(fd, 'id')!, pct = num(fd, 'disbursement_pct');
  await act(fd, `/customers/${id}`, pct == null ? 'Saved: no disbursement fee for this customer.' : `Saved: ${pct}% of the outlay. Files that are not invoiced yet are worked out again.`, async (sb) => {
    const { data, error } = await sb.from('customers').update({ disbursement_pct: pct }).eq('id', id).select('id');
    return error ?? (data.length ? null : { message: 'You cannot change this customer.' });
  });
}

/** An invoice is the outlay at cost, our fees, the disbursement fee of the customer and the VAT on those two. */
async function invoiceAmounts(fd: FormData, shipmentId: string) {
  const fee = num(fd, 'fee') ?? 0, refund_amount = num(fd, 'refund_amount') ?? 0;
  if (fee < 0 || refund_amount < 0) go(backPath(fd), 'err', 'The amounts of an invoice cannot be below zero.');
  const [file, settings] = await Promise.all([db().from('shipments').select('customers(disbursement_pct)').eq('id', shipmentId).maybeSingle(), loadSettings()]);
  const vat_pct = billing(settings).vat, p = invoiceParts(cents(fee), cents(refund_amount), { vat: vat_pct, pct: file.data?.customers?.disbursement_pct ?? null });
  return { amount: p.amount, refund_amount: p.outlay, disbursement_fee: p.disbursement, vat_pct, vat_amount: p.vat };
}

export async function addInvoice(fd: FormData) {
  const sid = str(fd, 'shipment_id')!;
  const no = str(fd, 'invoice_no');
  const parts = await invoiceAmounts(fd, sid);
  if (!no || !parts.amount) go(backPath(fd), 'err', 'Invoice number and amount are needed.');
  await act(fd, `/shipments/${sid}?tab=money`, `Invoice ${no} saved.`, async (sb) => {
    const { data, error: e } = await sb.from('invoices').insert({ shipment_id: sid, invoice_no: no, ...parts, ...inCurrency(fd), invoice_date: date(fd, 'invoice_date') ?? undefined, due_date: date(fd, 'due_date'), status: fd.get('issue') === 'yes' ? 'Issued' : 'Draft' }).select('status').single();
    return e ?? (data?.status === 'Draft' && fd.get('issue') === 'yes' ? INVOICE_WAITS : null);
  });
}

const INVOICE_WAITS = waits('Invoice saved, but its discount or due date', 'Until then it stays a draft.');

/** The answer to a discount, write-off or credit above somebody's limit. The database checks who may give it. */
export async function decideLimit(fd: FormData) {
  const yes = str(fd, 'step') === 'approve', mine = str(fd, 'step') === 'withdraw';
  await act(fd, '/payments', yes ? 'Approved. The change is now used.' : mine ? 'Request withdrawn.' : 'Request rejected.', async (sb) => {
    const { data: q } = await sb.from('limit_requests').select('kind, shipment_id').eq('id', str(fd, 'id')!).maybeSingle();
    const { error } = await sb.rpc('decide_limit', { p_id: str(fd, 'id')!, p_approve: yes, p_reason: str(fd, 'reason') ?? undefined });
    if (error) return error;
    if (yes && (q?.kind === 'Invoice' || q?.kind === 'Due date') && (await sb.from('limit_requests').select('id').eq('shipment_id', q.shipment_id!).eq('status', 'Waiting').in('kind', ['Invoice', 'Due date'])).data?.length) return { ok: 'Approved. The invoice still waits for another answer.' };
    return null;
  });
}

export async function invoiceStep(fd: FormData) {
  const id = str(fd, 'id')!;
  const step = str(fd, 'step');
  await act(fd, '/dashboard', 'Invoice updated.', async (sb) => {
    if (step === 'issue') {
      const { data, error } = await sb.from('invoices').update({ status: 'Issued' }).eq('id', id).select('status').maybeSingle();
      return error ?? (data?.status === 'Draft' ? INVOICE_WAITS : null);
    }
    if (step === 'edit') {
      const { data: inv } = await sb.from('invoices').select('shipment_id').eq('id', id).maybeSingle();
      if (!inv) return { message: 'This invoice was not found.' };
      const amounts = await invoiceAmounts(fd, inv.shipment_id);
      if (!amounts.amount) return { message: 'Enter the amount.' };
      // Only a draft: what the customer already received is not rewritten here.
      const { data, error } = await sb.from('invoices').update({ ...amounts, invoice_date: date(fd, 'invoice_date') ?? undefined, due_date: date(fd, 'due_date') }).eq('id', id).eq('status', 'Draft').select('shipment_id').maybeSingle();
      if (error) return error;
      if (!data) return { message: 'This invoice is already issued.' };
      return { ok: 'Draft invoice saved.' };
    }
    if (step === 'pay') {
      const amt = num(fd, 'amount');
      if (!amt || amt <= 0) return { message: 'Enter the amount received.' };
      const { data: inv } = await sb.from('invoices').select('amount_paid').eq('id', id).single();
      return (await sb.from('invoices').update({ amount_paid: (inv?.amount_paid ?? 0) + amt }).eq('id', id)).error;
    }
    return { message: 'Unknown step.' };
  });
}

// ── Transport and warehouse ───────────────────────────────────────────────
export async function addTransportJob(fd: FormData) {
  const sid = str(fd, 'shipment_id')!;
  const transporter = str(fd, 'transporter');
  if (!transporter) go(backPath(fd), 'err', 'Enter the transporter.');
  await act(fd, `/shipments/${sid}?tab=field`, 'Transport job added.', async (sb) => (await sb.from('transport_jobs').insert({
    shipment_id: sid, container_id: str(fd, 'container_id'), transporter, truck_no: str(fd, 'truck_no'), driver_name: str(fd, 'driver_name'),
    driver_phone: str(fd, 'driver_phone'), rate: num(fd, 'rate'), pickup_at: dateTime(fd, 'pickup_at'), delivery_address: str(fd, 'delivery_address'),
    status: oneOf(fd, 'status', ENUMS.transport) ?? 'Planned',
  })).error);
}

export async function transportStep(fd: FormData) {
  const me = await requireMe();
  const id = str(fd, 'id')!;
  const status = oneOf(fd, 'status', ENUMS.transport)!;
  const clerk = !canSeePrices(me.profile.role);
  const at = past(fd, 'at');
  await act(fd, '/dashboard', `Transport job: ${status}.`, async (sb) => {
    const patch: TablesUpdate<'transport_jobs'> = { status };
    // A Field Clerk cannot read the truck (it has a price), so the form says which file it is on; the database checks it.
    const { data: j } = clerk ? { data: null } : await sb.from('transport_jobs').select('shipment_id, status, delivered_at').eq('id', id).single();
    if (j?.status === 'Delivered' && status !== 'Delivered') return { message: 'This truck has already delivered.' };
    if (status === 'Dispatched' || status === 'In transit') patch.pickup_at = at ?? new Date().toISOString();
    if (status === 'Delivered') {
      // A photo that is added later keeps the time of the delivery.
      patch.delivered_at = at ?? j?.delivered_at ?? new Date().toISOString();
      const photos = files(fd, 'pod'), sid = clerk ? str(fd, 'shipment_id') : j?.shipment_id;
      if (photos.length && sid) {
        const r = await savePhotos(sb, sid, photos, 'POD', `Delivery ${str(fd, 'truck') ?? ''}`.trim(), me.profile.id);
        if (r.error) return r.error;
        patch.pod_doc_id = r.ids[0];
      }
    }
    if (clerk) return (await sb.rpc('field_truck_step', { p_id: id, p_status: status, p_at: at ?? undefined, p_pod_doc_id: patch.pod_doc_id ?? undefined })).error;
    return (await sb.from('transport_jobs').update(patch).eq('id', id)).error;
  });
}

// ── Waybill (CMR) ─────────────────────────────────────────────────────────
/** Prepares waybills for a file: one for each truck and container that has none yet, or as many as were asked for. The database fills them in. */
export async function createWaybills(fd: FormData) {
  const me = await requireMe(), back = backPath(fd, '/waybills');
  if (!canWork(me.profile.role, 'papers')) go(back, 'err', 'Your role cannot make waybills.');
  const sb = db(), asked = str(fd, 'file'), given = str(fd, 'shipment_id');
  // The choice reads "CNX-IMP-2026-0001 · 200123 · customer · BL". A register or BL number typed by hand works too.
  const key = asked?.split(' · ')[0]!.trim().replace(/["\\]/g, '') ?? '';
  const facts = sb.from('shipment_facts').select('id, file_ref');
  const { data: found, error: e1 } = given ? await facts.eq('id', given) : key ? await facts.or(`file_ref.eq."${key}",register_no.eq."${key}",bl_or_awb_no.eq."${key}"`).limit(2) : { data: [], error: null };
  if (e1) go(back, 'err', friendly(e1));
  if (found?.length !== 1) go(back, 'err', found?.length ? 'More than one file has that number. Choose the file from the list.' : 'Choose the file from the list, or type its file, register or BL number.');
  const sid = found[0]!.id!, ref = found[0]!.file_ref!;
  const clerk = !canSeePrices(me.profile.role);
  const [boxes, trucks, had] = await Promise.all([
    sb.from('containers').select('id').eq('shipment_id', sid).eq('archived', false).order('container_no'),
    (clerk ? sb.rpc('field_trucks', { p_shipment_id: sid }) : sb.from('transport_jobs').select('*').eq('shipment_id', sid)).eq('archived', false).neq('status', 'Cancelled').order('created_at'),
    sb.from('waybills').select('container_id, transport_job_id').eq('shipment_id', sid).eq('archived', false).neq('status', 'Cancelled'),
  ]);
  const failed = boxes.error ?? trucks.error ?? had.error;
  if (failed) go(back, 'err', friendly(failed));
  const doneBox = new Set(had.data!.map((w) => w.container_id)), doneJob = new Set(had.data!.map((w) => w.transport_job_id));
  const jobs = trucks.data!.filter((j) => !doneJob.has(j.id));
  jobs.forEach((j) => doneBox.add(j.container_id));
  const list: { transport_job_id?: string; container_id?: string }[] = [...jobs.map((j) => ({ transport_job_id: j.id })), ...boxes.data!.filter((c) => !doneBox.has(c.id)).map((c) => ({ container_id: c.id }))];
  const n = num(fd, 'how_many');
  if (n != null && (n < 1 || n > MAX_PRINT || !Number.isInteger(n))) go(back, 'err', `Make 1 to ${MAX_PRINT} waybills at a time.`);
  if (n == null && !list.length && had.data!.length) go(back, 'err', `Every truck and container of ${ref} already has a waybill. Type how many more you need.`);
  const want = Array.from({ length: n ?? Math.max(1, Math.min(list.length, MAX_PRINT)) }, (_, i) => ({ shipment_id: sid, waybill_no: '', ...list[i] }));
  const { data: made, error } = await sb.from('waybills').insert(want).select('id');
  if (error) go(back, 'err', friendly(error));
  if (made.length === 1) go(`/waybills/${made[0]!.id}`, 'ok', 'Waybill ready. Check it, then print.');
  go(`/waybills?view=all&q=${encodeURIComponent(ref)}`, 'ok', `${made.length} waybills ready.`);
}

const WAYBILL_TEXT = ['client', 'client_ref', 'declaration_no', 'bl_no', 'vessel', 'discharge_point', 'terminal', 'shipper', 'receiver', 'receiver_phone', 'receiver_contact', 'delivery_address', 'transporter',
  'truck_no', 'driver_name', 'driver_id_no', 'driver_phone', 'container_size', 'container_no', 'container_no_2', 'seal_departure', 'seal_arrival', 'remarks', 'officer_name', 'received_by'] as const;
const conditionsOf = (fd: FormData) => fd.getAll('conditions').filter((c): c is string => (CONDITIONS as readonly unknown[]).includes(c));

export async function saveWaybill(fd: FormData) {
  const id = str(fd, 'id')!;
  const items: Item[] = [];
  for (let i = 0; i < MAX_ITEMS; i++) {
    const n = (k: string) => { const t = str(fd, `${k}_${i}`), v = num(fd, `${k}_${i}`); if (t && (v == null || v < 0)) go(backPath(fd), 'err', `“${t.slice(0, 20)}” is not a number. Nothing was changed.`); return v ?? undefined; };
    const it = { marks: str(fd, `marks_${i}`) ?? undefined, goods: str(fd, `goods_${i}`) ?? undefined, pkgs: n('pkgs'), type: str(fd, `type_${i}`) ?? undefined, kg: n('kg'), cbm: n('cbm') };
    if (Object.values(it).some((v) => v !== undefined)) items.push(it);
  }
  await act(fd, `/waybills/${id}`, 'Waybill saved.', async (sb) => {
    const { data, error } = await sb.from('waybills').update({
      ...(Object.fromEntries(WAYBILL_TEXT.map((k) => [k, str(fd, k)])) as TablesUpdate<'waybills'>),
      delivery_date: date(fd, 'delivery_date') ?? undefined, release_date: date(fd, 'release_date'), conditions: conditionsOf(fd), items: items as unknown as NonNullable<Json>,
    }).eq('id', id).select('id').maybeSingle();
    return error ?? (data ? null : { message: 'You do not have permission to do that.' });
  });
}

export async function waybillStep(fd: FormData) {
  const me = await requireMe(), id = str(fd, 'id')!, step = str(fd, 'step');
  const at = step === 'sign' ? past(fd, 'at') : null;
  await act(fd, `/waybills/${id}`, step === 'sign' ? 'Signed copy saved. The delivery is complete.' : step === 'cancel' ? 'Waybill cancelled.' : 'Empty boxes filled in from the file.', async (sb) => {
    if (step === 'refill') return (await sb.rpc('refill_waybill', { p_id: id })).error;
    if (step === 'cancel') return (await sb.from('waybills').update({ status: 'Cancelled' }).eq('id', id)).error;
    if (step !== 'sign') return { message: 'Unknown step.' };
    const { data: w, error } = await sb.from('waybills').select('shipment_id, transport_job_id, waybill_no, status, remarks').eq('id', id).single();
    if (error) return error;
    if (w.status === 'Signed' || w.status === 'Cancelled') return { message: `This waybill is already ${w.status.toLowerCase()}.` };
    if (w.transport_job_id && !canWork(me.profile.role, 'field')) return { message: 'Your role cannot update trucks. Ask the field team to add the photo.' };
    const photos = files(fd, 'pod');
    if (!photos.length) return { message: 'Add a photo or scan of the signed waybill.' };
    const patch: TablesUpdate<'waybills'> = { received_by: str(fd, 'received_by') ?? undefined, remarks: str(fd, 'remarks') ?? w.remarks, conditions: conditionsOf(fd) };
    const first = await sb.from('waybills').update(patch).eq('id', id);
    if (first.error) return first.error;
    const saved = await savePhotos(sb, w.shipment_id, photos, 'POD', `Waybill ${w.waybill_no}`, me.profile.id);
    if (saved.error) return saved.error;
    const when = at ?? new Date().toISOString();
    // With a truck, the truck is delivered and the database completes its waybill.
    if (w.transport_job_id && !canSeePrices(me.profile.role)) return (await sb.rpc('field_truck_step', { p_id: w.transport_job_id, p_status: 'Delivered', p_at: at ?? undefined, p_pod_doc_id: saved.ids[0]! })).error;
    if (w.transport_job_id) {
      const { data: j } = await sb.from('transport_jobs').select('delivered_at').eq('id', w.transport_job_id).single();
      return (await sb.from('transport_jobs').update({ status: 'Delivered', delivered_at: at ?? j?.delivered_at ?? when, pod_doc_id: saved.ids[0]! }).eq('id', w.transport_job_id)).error;
    }
    return (await sb.from('waybills').update({ status: 'Signed', signed_doc_id: saved.ids[0]!, delivery_date: when.slice(0, 10) }).eq('id', id)).error;
  });
}

/** The company numbers and the claim days that are printed on every waybill. */
export async function saveWaybillCompany(fd: FormData) {
  await requireManager('/waybills');
  const days = num(fd, 'claim_days');
  if (!days || days < 1 || !Number.isInteger(days)) go('/waybills', 'err', 'Enter the number of days for a claim.');
  await act(fd, '/waybills', 'Saved. It is on every waybill from now on.', async (sb) => (await sb.from('settings').update({ value: { reg_no: str(fd, 'reg_no') ?? '', tin: str(fd, 'tin') ?? '', claim_days: days } }).eq('key', 'waybill')).error);
}

export async function addMovement(fd: FormData) {
  const me = await requireMe();
  const type = oneOf(fd, 'movement_type', ENUMS.movement);
  const qty = num(fd, 'quantity');
  const customer = str(fd, 'customer_id');
  const item = str(fd, 'item');
  if (!type || !qty || !customer || !item) go(backPath(fd, '/warehouse'), 'err', 'Customer, type, item and quantity are needed.');
  await act(fd, '/warehouse', `${type} recorded.`, async (sb) => {
    let photo: string | null = null;
    const f = file(fd, 'photo');
    const sid = str(fd, 'shipment_id');
    if (f) { const r = await saveDocument(sb, sid, f, 'Other', me.profile.id); if (r.error) return r.error; photo = r.id!; }
    return (await sb.from('warehouse_movements').insert({
      shipment_id: sid, customer_id: customer, movement_type: type, item, quantity: type === 'Dispatch' ? Math.abs(qty) : qty,
      unit: str(fd, 'unit') ?? 'pcs', location: str(fd, 'location'), condition_notes: str(fd, 'condition_notes'), photo_file_id: photo,
      moved_at: dateTime(fd, 'moved_at') ?? undefined, handled_by: me.profile.id,
    })).error;
  });
}

// ── Exceptions and actions ────────────────────────────────────────────────
export async function raiseException(fd: FormData) {
  const me = await requireMe();
  const type = oneOf(fd, 'type', ENUMS.exception);
  const description = str(fd, 'description');
  if (!type || !description) go(backPath(fd, '/exceptions'), 'err', 'Type and description are needed.');
  await act(fd, '/exceptions', str(fd, 'said') ?? 'Exception raised.', async (sb) => {
    const { error } = await sb.from('exceptions').insert({
    shipment_id: str(fd, 'shipment_id'), type, description, raised_by: me.profile.id, owner_id: str(fd, 'owner_id'),
    escalation_level: Math.min(4, Math.max(1, num(fd, 'escalation_level') ?? 1)), due: dateTime(fd, 'due'), cost_impact: num(fd, 'cost_impact'),
    });
    const photos = files(fd, 'photos'), sid = str(fd, 'shipment_id');
    return error ?? (photos.length && sid ? (await savePhotos(sb, sid, photos, 'Other', `Problem ${type.toLowerCase()}`, me.profile.id)).error : null);
  });
}

export async function updateException(fd: FormData) {
  const id = str(fd, 'id')!;
  const step = str(fd, 'step');
  await act(fd, '/exceptions', 'Exception updated.', async (sb) => {
    if (step === 'escalate') {
      const { data: x } = await sb.from('exceptions').select('escalation_level').eq('id', id).single();
      return (await sb.from('exceptions').update({ escalation_level: Math.min(4, (x?.escalation_level ?? 1) + 1), owner_id: str(fd, 'owner_id') ?? undefined }).eq('id', id)).error;
    }
    if (step === 'resolve') return (await sb.from('exceptions').update({
      resolution: str(fd, 'resolution'), root_cause: oneOf(fd, 'root_cause', ENUMS.rootCause), cost_impact: num(fd, 'cost_impact'), resolved_at: new Date().toISOString(),
    }).eq('id', id)).error;
    if (step === 'assign') return (await sb.from('exceptions').update({ owner_id: str(fd, 'owner_id'), due: dateTime(fd, 'due') }).eq('id', id)).error;
    return { message: 'Unknown step.' };
  });
}

export async function addAction(fd: FormData) {
  const description = str(fd, 'description');
  const source = oneOf(fd, 'source', ENUMS.actionSource);
  if (!description || !source) go(backPath(fd, '/exceptions'), 'err', 'Source and description are needed.');
  await act(fd, '/exceptions', 'Action added.', async (sb) => (await sb.from('actions').insert({
    source, description, owner_id: str(fd, 'owner_id'), due: date(fd, 'due'), exception_id: str(fd, 'exception_id'),
  })).error);
}

export async function setActionStatus(fd: FormData) {
  const status = oneOf(fd, 'status', ENUMS.actionStatus)!;
  await act(fd, '/exceptions', `Action: ${status}.`, async (sb) => (await sb.from('actions').update({
    status, completed_at: status === 'Done' ? new Date().toISOString() : null,
  }).eq('id', str(fd, 'id')!)).error);
}

// ── Customers ─────────────────────────────────────────────────────────────
function customerFields(fd: FormData): TablesUpdate<'customers'> {
  return {
    name: str(fd, 'name') ?? undefined, tin: str(fd, 'tin'), contact_person: str(fd, 'contact_person'), phone: str(fd, 'phone'),
    email: str(fd, 'email'), address: str(fd, 'address'), credit_terms_days: num(fd, 'credit_terms_days') ?? 0,
    risk_rating: oneOf(fd, 'risk_rating', ENUMS.risk) ?? 'Low', prepayment_required: bool(fd, 'prepayment_required'), notes: str(fd, 'notes'),
    ...(fd.has('free_days') ? { free_days: num(fd, 'free_days') } : {}),
    ...(fd.has('aliases') ? { aliases: [...new Set((str(fd, 'aliases') ?? '').split(/\n/).map((x) => x.trim().toUpperCase()).filter(Boolean))] } : {}),
  };
}

/** Another customer with this name: two records would split one customer's files. */
const twin = async (sb: SB, name: string, self?: string) =>
  sameCustomer(name, await every((a, b) => sb.from('customers').select('id, name, aliases').eq('archived', false).order('id').range(a, b)).then((l) => l.filter((c) => c.id !== self)));

export async function createCustomer(fd: FormData) {
  await requireMe();
  const name = str(fd, 'name');
  if (!name) go('/customers', 'err', 'Enter the customer name.');
  const same = await twin(db(), name);
  if (same) go(`/customers/${same.id}`, 'err', `Not added: “${name}” is already here as “${same.name}”. This is that customer.`);
  const { data, error } = await db().from('customers').insert(customerFields(fd) as TablesInsert<'customers'>).select('id, credit_terms_days').single();
  if (error) go('/customers', 'err', friendly(error));
  go(`/customers/${data.id}`, 'ok', data.credit_terms_days < (num(fd, 'credit_terms_days') ?? 0) ? 'Customer added. The credit days are above your limit, so they wait for approval.' : 'Customer added.');
}

export async function updateCustomer(fd: FormData) {
  const id = str(fd, 'id')!;
  await act(fd, `/customers/${id}`, 'Customer saved.', async (sb) => {
    // Only a new name is checked, so a customer who is in the list twice can still be edited.
    const name = str(fd, 'name'), { data: old } = await sb.from('customers').select('name').eq('id', id).single();
    const same = name && name !== old?.name ? await twin(sb, name, id) : undefined;
    if (same) return { message: `Not saved: there is already a customer named “${same.name}”.` };
    const { data, error } = await sb.from('customers').update(customerFields(fd)).eq('id', id).select('credit_terms_days').maybeSingle();
    if (error) return error;
    return data && data.credit_terms_days < (num(fd, 'credit_terms_days') ?? 0) ? waits('Customer saved, but the extra credit', `Until then it stays ${data.credit_terms_days} days.`) : null;
  });
}

/** The customer's price list: it prices new files by itself. */
export async function updateRateCard(fd: FormData) {
  const me = await requireMe();
  const id = str(fd, 'id')!;
  if (!canPay(me.profile.role)) go(`/customers/${id}`, 'err', 'Only finance or a manager can change prices.');
  const box = (names: Record<string, string>) => Object.fromEntries(Object.entries(names).flatMap(([k, f]) => { const n = amount(fd, f); return n ? [[k, n]] : []; }));
  const tiers = bool(fd, 'tiered') ? [1, 2, 3].map((t) => ({ upTo: t === 3 ? null : amount(fd, `t${t}upTo`), per20: amount(fd, `t${t}r20`) ?? 0, per40: amount(fd, `t${t}r40`) ?? 0 })).filter((t) => t.per20 || t.per40) : [];
  const revenue: Record<string, Json> = box({ per20: 'rev20', per40: 'rev40', perOther: 'revOther', perBL: 'perBL', perShipment: 'revShipment' });
  if (tiers.length) revenue.tiers = tiers;
  const expense = box({ per20: 'exp20', per40: 'exp40', perOther: 'expOther', opsMin: 'opsMin', opsPerExtra: 'opsPerExtra', perShipment: 'expShipment' });
  const card: Json = Object.keys(revenue).length || Object.keys(expense).length ? { currency: oneOf(fd, 'card_currency', CURRENCIES) ?? 'USD', revenue, expense } : {};
  await act(fd, `/customers/${id}`, 'Price list saved.', async (sb) => {
    const e = (await sb.from('customers').update({ rate_card: card }).eq('id', id)).error;
    if (e || !bool(fd, 'reprice')) return e;
    return (await sb.rpc('reprice_customer', { p_customer_id: id })).error;
  });
}

// ── Settings and users (managers) ─────────────────────────────────────────
async function requireManager(back: string) {
  const me = await requireMe();
  if (!isManager(me.profile.role)) go(back, 'err', 'Only a manager can do that.');
  return me;
}

/** A number typed in a form, zero or more; null when it is empty or not a number. */
const amount = (fd: FormData, k: string) => { const n = num(fd, k); return n != null && n >= 0 ? n : null; };

export async function updateLimits(fd: FormData) {
  const me = await requireManager('/settings');
  if (!canSetLimits(me.profile.role)) go('/settings', 'err', 'Only the Managing Director can change approval limits.');
  const key = str(fd, 'key')!;
  await act(fd, '/settings', 'Limits saved.', async (sb) => {
    const { data: s, error } = await sb.from('settings').select('value').eq('key', key).single();
    if (error) return error;
    const limits: Record<string, number | null> = {};
    for (const r of ENUMS.role.filter(approves)) {
      const n = amount(fd, `role_${r}`);
      if (n == null && !bool(fd, `nolimit_${r}`)) return { message: `Enter a number for ${r}, or tick "No limit". Nothing was changed.` };
      limits[r] = bool(fd, `nolimit_${r}`) ? null : n;
    }
    return (await sb.from('settings').update({ value: { ...(s.value as Record<string, Json>), limits } }).eq('key', key)).error;
  });
}

/** Who may open the Monthly dashboard, the Cash flow forecast or the Commercial pages. The database refuses this from anybody but the Managing Director. */
export async function updateMonthlyAccess(fd: FormData) { await saveAccess(fd, 'access.monthly', '/reports/monthly'); }
export async function updateForecastAccess(fd: FormData) { await saveAccess(fd, 'access.forecast', '/reports/forecast'); }
export async function updateCommercialAccess(fd: FormData) { await saveAccess(fd, 'access.commercial', '/commercial/quotations'); }
async function saveAccess(fd: FormData, key: string, page: string) {
  const me = await requireMe();
  if (!canSetLimits(me.profile.role)) go('/dashboard', 'err', 'Only the Managing Director can choose who sees this page.');
  const people = [...new Set(fd.getAll('people').map(String).filter(isId))].slice(0, 200);
  await act(fd, page, people.length ? `Saved. ${people.length} other ${people.length === 1 ? 'person' : 'people'} can open this page.` : 'Saved. Only you can open this page.', async (sb) => {
    const { data, error } = await sb.from('settings').update({ value: { people } }).eq('key', key).select('key');
    return error ?? (data.length ? null : { message: 'Nothing was saved. Please try again.' });
  });
}

/** The rates of the cash flow forecast. The names of the charges are fixed, so an amount can never land on another charge. */
export async function updateForecastRates(fd: FormData) {
  await forecastEditor();
  await act(fd, FORECAST, 'Rates saved. The forecast uses them at once.', async (sb) => {
    const now = await forecastNow(sb);
    if ('message' in now) return now;
    const charges = CHARGES.map((c, i) => {
      const n = (k: string) => Math.max(0, num(fd, `${k}_${i}`) ?? 0);
      return { name: c.name, r20: n('r20'), r40: n('r40'), flat: n('flat'), pct: Math.min(100, n('pct')), currency: oneOf(fd, `cur_${i}`, CURRENCIES) ?? 'GHS',
        days: Math.max(-365, Math.min(365, Math.round(num(fd, `days_${i}`) ?? c.days))), payee: str(fd, `payee_${i}`)?.slice(0, 80) ?? c.payee, imports: bool(fd, `imp_${i}`), exports: bool(fd, `exp_${i}`) };
    });
    const history = Math.max(0, Math.min(12, Math.round(num(fd, 'history') ?? 4)));
    return (await sb.from('settings').update({ value: { ...now.value, charges, history } as unknown as NonNullable<Json> }).eq('key', 'forecast.assumptions')).error;
  });
}
/** What demurrage costs per container per day, in three levels. */
export async function updateForecastDemurrage(fd: FormData) {
  await forecastEditor();
  await act(fd, FORECAST, 'Demurrage levels saved. The forecast uses them at once.', async (sb) => {
    const now = await forecastNow(sb);
    if ('message' in now) return now;
    const n = (k: string) => Math.max(0, num(fd, k) ?? 0), d = (k: string) => Math.min(365, Math.round(n(k)));
    const demurrage = { rate1: n('rate1'), days1: d('days1'), rate2: n('rate2'), days2: d('days2'), rate3: n('rate3'), currency: oneOf(fd, 'currency', CURRENCIES) ?? 'USD', clear: d('clear') };
    return (await sb.from('settings').update({ value: { ...now.value, demurrage } as unknown as NonNullable<Json> }).eq('key', 'forecast.assumptions')).error;
  });
}
/** Which charges we pay for which customer. */
export async function updateForecastClients(fd: FormData) {
  await forecastEditor();
  await act(fd, FORECAST, 'Customers saved. The forecast uses them at once.', async (sb) => {
    const now = await forecastNow(sb);
    if ('message' in now) return now;
    const picked = (k: string) => { const l = fd.getAll(`on_${k}`).map(String); return CHARGES.map((c) => c.name).filter((n) => l.includes(n)); };
    const rows = fd.getAll('row').map(String).slice(0, 2000).flatMap((v) => { try { const r = JSON.parse(v) as { k: string; id?: string; name: string }; return [{ ...(r.id && isId(r.id) && { id: r.id }), name: String(r.name).slice(0, 200), on: picked(r.k) }]; } catch { return []; } });
    return (await sb.from('settings').update({ value: { ...now.value, standard: picked('standard'), clients: rows } as unknown as NonNullable<Json> }).eq('key', 'forecast.assumptions')).error;
  });
}
const FORECAST = '/reports/forecast/assumptions';
async function forecastEditor() {
  const me = await requireMe();
  if (!isManager(me.profile.role) || !canSeeForecast(me.profile, await loadSettings())) go('/dashboard', 'err', 'Only the Managing Director and managers they chose can change these assumptions.');
}
async function forecastNow(sb: SB): Promise<{ value: Record<string, Json> } | { message: string }> {
  const { data, error } = await sb.from('settings').select('value').eq('key', 'forecast.assumptions').single();
  return error ? error : { value: (data.value ?? {}) as Record<string, Json> };
}

export async function updateSetting(fd: FormData) {
  await requireManager('/settings');
  const key = str(fd, 'key')!;
  await act(fd, '/settings', 'Setting saved.', async (sb) => {
    const { data: s, error } = await sb.from('settings').select('value').eq('key', key).single();
    if (error) return error;
    let value: Json = amount(fd, 'value');
    if (s.value && typeof s.value === 'object' && !Array.isArray(s.value)) {
      value = { ...s.value };
      for (const k of Object.keys(value).filter((k) => fd.has(`v_${k}`))) {
        const n = amount(fd, `v_${k}`);
        if (n == null || (key === 'fx_to_ghs' && n === 0)) return { message: `Enter a number${key === 'fx_to_ghs' ? ' above zero' : ''} in every box. Nothing was changed.` };
        value[k] = n;
      }
    }
    if (value == null) return { message: 'Enter a number. Nothing was changed.' };
    if (key === 'billing') {
      const b = value as { vat_pct: number; disbursement_min_pct: number; disbursement_max_pct: number };
      if (b.vat_pct > 100 || b.disbursement_max_pct > 100 || b.disbursement_min_pct > b.disbursement_max_pct) return { message: 'Percentages go up to 100, and the lowest disbursement fee cannot be above the highest. Nothing was changed.' };
    }
    return (await sb.from('settings').update({ value }).eq('key', key)).error;
  });
}

/** What the form for a new file starts with. */
export async function updateDefaults(fd: FormData) {
  await requireManager('/settings');
  const regimes = [...new Set((str(fd, 'regimes') ?? '').split('\n').map((r) => r.trim().slice(0, 60)).filter(Boolean))].slice(0, 40);
  await act(fd, '/settings', 'Starting values saved.', async (sb) => {
    const currency = oneOf(fd, 'currency', CURRENCIES);
    if (!currency) return { message: 'Choose a currency. Nothing was changed.' };
    return (await sb.from('settings').update({ value: { port_of_discharge: str(fd, 'port_of_discharge')?.slice(0, 80) ?? '', currency, regimes } }).eq('key', 'form_defaults')).error;
  });
}

/** Which papers a new file should expect, per service. */
export async function updateExpected(fd: FormData) {
  await requireManager('/settings');
  const value = Object.fromEntries(ENUMS.service.map((sv) => [sv, fd.getAll(`docs_${sv}`).map(String).filter((d) => (ENUMS.docType as readonly string[]).includes(d))]));
  await act(fd, '/settings', 'Expected papers saved.', async (sb) => (await sb.from('settings').update({ value }).eq('key', 'expected_documents')).error);
}

/** Hours allowed for each working step: this sets the deadline of the automatic next action. */
export async function updateStepHours(fd: FormData) {
  await requireManager('/settings');
  await act(fd, '/settings', 'Deadlines saved.', async (sb) => {
    const { data, error } = await sb.from('work_steps').select('key, due_hours');
    if (error) return error;
    for (const w of data) {
      const n = amount(fd, `h_${w.key}`);
      if (!n) return { message: 'Enter the hours for every step.' };
      if (Math.round(n) !== w.due_hours) { const e = (await sb.from('work_steps').update({ due_hours: Math.round(n) }).eq('key', w.key)).error; if (e) return e; }
    }
  });
}

const tempPassword = () => 'Cnx-' + randomBytes(9).toString('base64url');
async function showPassword(email: string, pw: string) {
  (await cookies()).set('new_pw', JSON.stringify({ email, pw }), { httpOnly: true, sameSite: 'strict', maxAge: 300, path: '/settings/users', secure: process.env.NODE_ENV === 'production' });
}

export async function createStaff(fd: FormData) {
  await requireManager('/settings/users');
  const email = str(fd, 'email')?.toLowerCase();
  const name = str(fd, 'full_name');
  if (!email || !name) go('/settings/users', 'err', 'Name and email are needed.');
  const sb = db();
  const { error } = await sb.from('profiles').insert({
    full_name: name, email, phone: str(fd, 'phone'), role: oneOf(fd, 'role', ENUMS.role) ?? 'Officer',
    desk: oneOf(fd, 'desk', ENUMS.desk), line_manager_id: str(fd, 'line_manager_id'), active: true,
  });
  if (error) go('/settings/users', 'err', friendly(error));
  const pw = tempPassword();
  const { error: ae } = await adminDb().auth.admin.createUser({ email, password: pw, email_confirm: true, user_metadata: { full_name: name, must_change_password: true } });
  if (ae) go('/settings/users', 'err', `Profile saved, but the login could not be created: ${ae.message}`);
  await showPassword(email, pw);
  go('/settings/users', 'ok', `${name} added.`);
}

export async function updateStaff(fd: FormData) {
  await requireManager('/settings/users');
  const id = str(fd, 'id')!;
  await act(fd, '/settings/users', 'Staff member saved.', async (sb) => (await sb.from('profiles').update({
    full_name: str(fd, 'full_name') ?? undefined, phone: str(fd, 'phone'), role: oneOf(fd, 'role', ENUMS.role) ?? undefined,
    ...(fd.has('email') ? { email: str(fd, 'email')?.toLowerCase() ?? null } : {}),
    desk: oneOf(fd, 'desk', ENUMS.desk), line_manager_id: str(fd, 'line_manager_id'), active: bool(fd, 'active'),
  }).eq('id', id)).error);
}

export async function resetStaffPassword(fd: FormData) {
  await requireManager('/settings/users');
  const { data: p } = await db().from('profiles').select('user_id, email, full_name').eq('id', str(fd, 'id')!).single();
  if (!p?.email) go('/settings/users', 'err', 'This person has no email.');
  // Supabase Auth changes are not in the change log, so record this one first.
  const { error: le } = await db().rpc('log_password_reset', { p_profile_id: str(fd, 'id')! });
  if (le) go('/settings/users', 'err', friendly(le));
  const pw = tempPassword();
  const admin = adminDb();
  const { error } = p.user_id
    ? await admin.auth.admin.updateUserById(p.user_id, { password: pw, user_metadata: { must_change_password: true } })
    : await admin.auth.admin.createUser({ email: p.email, password: pw, email_confirm: true, user_metadata: { full_name: p.full_name, must_change_password: true } });
  if (error) go('/settings/users', 'err', error.message);
  await showPassword(p.email, pw);
  go('/settings/users', 'ok', `New one-time password for ${p.full_name}.`);
}
