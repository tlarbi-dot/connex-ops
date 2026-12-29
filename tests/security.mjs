// Calls the Supabase API directly, bypassing the app, to check the database's own rules.
// Local test stack with sample data only:  TEST_PASSWORD=... npm run test:security
import { createClient } from '@supabase/supabase-js';
const url = process.env.NEXT_PUBLIC_SUPABASE_URL, anon = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
if (!/127\.0\.0\.1|localhost/.test(url)) { console.error('Refusing to run against a non-local project'); process.exit(1); }
const as = async (email) => { const c = createClient(url, anon, { auth: { persistSession: false } }); if (email) { const { error } = await c.auth.signInWithPassword({ email, password: process.env.TEST_PASSWORD }); if (error) throw error; } return c; };
const [mgr, off, exp, lead, fin, view, md, nobody] = await Promise.all(['ops.manager', 'import.officer', 'export.officer', 'import.lead', 'finance', 'viewer', 'managing.director', null].map((n) => as(n && n + '@example.com')));
// The system itself, only to make an advance old enough to be overdue.
const system = createClient(url, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
let bad = 0;
const check = (name, pass, info = '') => { if (!pass) bad++; console.log(pass ? 'ok  ' : 'FAIL', name, !pass || process.env.VERBOSE ? `[${info}]` : ''); };
const denied = (name, r) => check(name, !!r.error || (Array.isArray(r.data) && r.data.length === 0), r.error?.message ?? (r.data?.length ? JSON.stringify(r.data) : 'no rows'));
const allowed = (name, r) => check(name, !r.error && (!Array.isArray(r.data) || r.data.length > 0), r.error?.message ?? 'no rows');

const { data: ship } = await mgr.from('shipments').select('id, customer_id').eq('service_type', 'Import').limit(1).single();
const { data: people } = await mgr.from('profiles').select('id, email, role');
const pid = (e) => people.find((p) => p.email === e + '@example.com').id;
const crew = { assigned_officer_id: pid('import.officer'), desk_lead_id: pid('import.lead') };
const ask = async (c, amount, extra = {}) => (await c.from('payment_requests').insert({ shipment_id: ship.id, payee: 'Security test', payee_type: 'Other', amount, status: 'Submitted', ...extra }).select().single());
const upd = (c, t, id, v) => c.from(t).update(v).eq('id', id).select();

denied('anonymous cannot read shipments', await nobody.from('shipments').select('id'));
denied('anonymous cannot read the overview', await nobody.from('open_shipments_overview').select('id'));
check('anonymous is refused the stock view', !!(await nobody.from('warehouse_stock').select('*')).error);
allowed('viewer can read', await view.from('shipments').select('id'));
denied('anonymous cannot read settings through a function', await nobody.rpc('setting', { p_key: 'authority.payment_request' }));
denied('anonymous cannot run the overdue job', await nobody.rpc('refresh_overdue'));
denied('staff cannot run the overdue job', await off.rpc('refresh_overdue'));

// Someone who signs up by themselves gets an inactive profile and must see nothing.
const stranger = createClient(url, anon, { auth: { persistSession: false } });
const su = await stranger.auth.signUp({ email: `stranger-${Date.now()}@example.com`, password: 'Stranger-pass-1', options: { data: { full_name: 'Stranger' } } });
check('stranger can only get an inactive login', !!su.data.session, su.error?.message);
for (const t of ['shipments', 'customers', 'payment_requests', 'documents', 'settings', 'audit_log', 'open_shipments_overview', 'container_status', 'warehouse_stock'])
  denied(`stranger sees no ${t}`, await stranger.from(t).select('*'));
const others = await stranger.from('profiles').select('email');
check('stranger sees only their own profile', others.data?.length === 1, JSON.stringify(others));
check('stranger cannot read settings through a function', (await stranger.rpc('setting', { p_key: 'authority.payment_request' })).data === null);
denied('stranger cannot open a shipment', await stranger.from('shipments').insert({ customer_id: ship.customer_id, service_type: 'Import' }).select());
denied('stranger cannot activate themselves', await stranger.from('profiles').update({ active: true }).eq('user_id', su.data.user.id).select());
denied('stranger cannot upload', await stranger.storage.from('documents').upload('x/stranger.txt', new Blob(['x'])));
check('stranger cannot list documents', !(await stranger.storage.from('documents').list('')).data?.length);

denied('viewer cannot edit a shipment', await upd(view, 'shipments', ship.id, { next_action: 'x' }));
denied('viewer cannot open a shipment', await view.from('shipments').insert({ customer_id: ship.customer_id, service_type: 'Import' }).select());
denied('viewer cannot upload', await view.storage.from('documents').upload('x/viewer.txt', new Blob(['x'])));
denied('officer cannot delete', await off.from('shipments').delete().eq('id', ship.id).select());
denied('officer cannot archive a file', await upd(off, 'shipments', ship.id, { archived: true }));
denied('officer cannot read the audit log', await off.from('audit_log').select('id'));
const forged = await off.from('shipments').insert({ customer_id: ship.customer_id, service_type: 'Import', ...crew, file_ref: 'FAKE-1', created_by: ship.id, created_at: '2020-01-01' }).select().single();
check('forged file number, author and date are ignored', /^CNX-IMP-\d{4}-\d{4}$/.test(forged.data?.file_ref) && forged.data.created_by !== ship.id && forged.data.created_at > '2026', forged.error?.message);
denied('file number cannot be changed', await upd(off, 'shipments', ship.id, { file_ref: 'FAKE-2' }));
denied('bad container number is refused', await off.from('containers').insert({ shipment_id: ship.id, container_no: 'ABC123' }).select());
const { data: log1 } = await mgr.from('audit_log').select('id').limit(1).single();
denied('manager cannot edit the change log', await upd(mgr, 'audit_log', log1.id, { action: 'insert' }));
denied('manager cannot delete from the change log', await mgr.from('audit_log').delete().eq('id', log1.id).select());
denied('nobody can write the audit log', await mgr.from('audit_log').insert({ table_name: 'x', record_id: ship.id, action: 'insert' }).select());
for (const [who, c] of [['manager', mgr], ['finance', fin]]) {
  denied(`${who} cannot change limits`, await c.from('settings').update({ value: 1 }).eq('key', 'authority.payment_request').select());
  denied(`${who} cannot archive or rename limits`, await c.from('settings').update({ archived: true, key: 'x' }).eq('key', 'authority.payment_request').select());
}
denied('manager cannot add a second set of limits', await mgr.from('settings').insert({ key: 'authority.test', value: 1 }).select());
const { data: lim } = await md.from('settings').select('value').eq('key', 'authority.quote_discount').single();
allowed('managing director changes limits', await md.from('settings').update({ value: lim.value }).eq('key', 'authority.quote_discount').select());
denied('manager cannot become managing director', await upd(mgr, 'profiles', pid('ops.manager'), { role: 'Managing Director' }));
denied('manager cannot add a managing director', await mgr.from('profiles').insert({ full_name: 'x', role: 'Managing Director' }).select());
denied('manager cannot remove the managing director', await upd(mgr, 'profiles', pid('managing.director'), { role: 'Viewer' }));
denied('manager cannot switch off the managing director', await upd(mgr, 'profiles', pid('managing.director'), { active: false }));
check('manager cannot reset the password of the managing director', !!(await mgr.rpc('log_password_reset', { p_profile_id: pid('managing.director') })).error);
allowed('manager still edits other staff', await upd(mgr, 'profiles', pid('import.lead'), { desk: 'Import' }));
allowed('manager still changes thresholds', await mgr.from('settings').update({ value: 48 }).eq('key', 'cash_advance_retire_hours').select());
denied('officer cannot change limits', await off.from('settings').update({ value: 1 }).eq('key', 'authority.payment_request').select());
const { data: meOff } = await off.from('profiles').select('id').eq('email', 'import.officer@example.com').single();
denied('officer cannot promote themselves', await upd(off, 'profiles', meOff.id, { role: 'Admin' }));

denied('officer cannot log a password reset', await off.rpc('log_password_reset', { p_profile_id: meOff.id }));
check('manager password reset is logged', !(await mgr.rpc('log_password_reset', { p_profile_id: meOff.id })).error && (await mgr.from('audit_log').select('id').eq('record_id', meOff.id).contains('new_values', { password: 'reset by a manager' })).data.length > 0);

let r = await ask(off, 4000, { approved_by: meOff.id, approved_at: '2020-01-01' });
check('forged approval on a new request is ignored', !r.error && r.data.approved_by === null, r.error?.message);
const p1 = r.data.id;
denied('request cannot be created already approved', await off.from('payment_requests').insert({ shipment_id: ship.id, payee: 'x', payee_type: 'Other', amount: 1, status: 'Approved' }).select());
denied('officer cannot approve own request', await upd(off, 'payment_requests', p1, { status: 'Approved' }));
r = await exp.from('payment_requests').select('requested_by').eq('id', p1).single();
await upd(off, 'payment_requests', p1, { requested_by: null });
check('requester cannot be rewritten', (await mgr.from('payment_requests').select('requested_by').eq('id', p1).single()).data.requested_by === meOff.id);
denied('amount is frozen after submitting', await upd(off, 'payment_requests', p1, { amount: 9 }));
denied('another officer (limit 0) cannot approve', await upd(exp, 'payment_requests', p1, { status: 'Approved' }));
denied('cannot jump from submitted to paid', await upd(fin, 'payment_requests', p1, { status: 'Paid' }));
allowed('desk lead approves 4,000 (limit 5,000)', await upd(lead, 'payment_requests', p1, { status: 'Approved' }));
denied('officer cannot mark it paid', await upd(off, 'payment_requests', p1, { status: 'Paid' }));
allowed('finance marks it paid', await upd(fin, 'payment_requests', p1, { status: 'Paid' }));
denied('receipt is required', await upd(fin, 'payment_requests', p1, { status: 'Receipted' }));
r = await ask(fin, 100); const p2 = r.data.id;
await upd(lead, 'payment_requests', p2, { status: 'Approved' });
denied('finance cannot pay their own request', await upd(fin, 'payment_requests', p2, { status: 'Paid' }));
allowed('someone else pays it', await upd(mgr, 'payment_requests', p2, { status: 'Paid' }));
r = await ask(off, 5001); denied('desk lead cannot approve 5,001', await upd(lead, 'payment_requests', r.data.id, { status: 'Approved' }));
r = await ask(off, 400, { currency: 'USD' }); denied('foreign currency counts: USD 400 is over 5,000 GHS', await upd(lead, 'payment_requests', r.data.id, { status: 'Approved' }));
const { data: fx } = await mgr.from('settings').select('value').eq('key', 'fx_to_ghs').single();
await mgr.from('settings').update({ value: { ...fx.value, USD: 0 } }).eq('key', 'fx_to_ghs');
denied('a zero exchange rate does not open the limit', await upd(lead, 'payment_requests', r.data.id, { status: 'Approved' }));
await mgr.from('settings').update({ value: fx.value }).eq('key', 'fx_to_ghs');
r = await ask(off, 60000); denied('operations manager cannot approve 60,000', await upd(mgr, 'payment_requests', r.data.id, { status: 'Approved' }));

// A receipt is a paper with a file behind it.
const receipt = async (c, advance, file_path) => {
  const d = await c.from('documents').insert({ shipment_id: ship.id, doc_type: 'Receipt', status: 'Received', file_path }).select().single();
  return c.from('cash_advance_receipts').insert({ cash_advance_id: advance, document_id: d.data?.id }).select();
};
const spend = (c, id, spent, back) => upd(c, 'cash_advances', id, { retired_at: new Date().toISOString(), amount_spent: spent, balance_returned: back });
for (const a of (await fin.from('cash_advances').select('id').eq('officer_id', meOff.id).in('status', ['Issued', 'Overdue'])).data) await spend(fin, a.id, 0, 0);
for (const a of (await fin.from('cash_advances').select('id').eq('officer_id', meOff.id).eq('status', 'Requested')).data) await upd(fin, 'cash_advances', a.id, { archived: true });
r = await off.from('cash_advances').insert({ shipment_id: ship.id, officer_id: meOff.id, amount: 1000, purpose: 'Security test' }).select().single();
const c1 = r.data?.id; allowed('officer requests cash', r);
denied('officer cannot approve own cash', await upd(off, 'cash_advances', c1, { approved_by: meOff.id }));
denied('cash cannot be issued before approval', await upd(fin, 'cash_advances', c1, { status: 'Issued' }));
allowed('desk lead approves cash', await upd(lead, 'cash_advances', c1, { approved_by: meOff.id }));
denied('cash amount is frozen after approval', await upd(off, 'cash_advances', c1, { amount: 9000 }));
denied('officer cannot issue cash to themselves', await upd(off, 'cash_advances', c1, { status: 'Issued' }));
r = await upd(fin, 'cash_advances', c1, { status: 'Issued' }); allowed('finance issues cash', r);
check('retire by = issued + 48 h', r.data && new Date(r.data[0].retire_due) - new Date(r.data[0].issued_at) === 48 * 3600e3);
const cash = (c, amount) => c.from('cash_advances').insert({ shipment_id: ship.id, officer_id: meOff.id, amount, purpose: 'Security test' }).select().single();
r = await cash(off, 50); const c2 = r.data?.id; allowed('a second advance is fine while nothing is overdue', r);
await upd(lead, 'cash_advances', c2, { approved_by: meOff.id });
await system.from('cash_advances').update({ issued_at: new Date(Date.now() - 50 * 3600e3).toISOString() }).eq('id', c1);
denied('no new advance while one is overdue', await cash(off, 10));
denied('nobody else can ask for them either', await cash(mgr, 10));
denied('no cash is handed out while one is overdue', await upd(fin, 'cash_advances', c2, { status: 'Issued' }));
denied('an overdue advance cannot be hidden', await upd(off, 'cash_advances', c1, { archived: true }));
denied('cash cannot be retired without a receipt', await spend(off, c1, 900, 100));
await receipt(off, c1, null);
denied('an empty paper is not a receipt', await spend(off, c1, 900, 100));
await receipt(off, c1, 'x/receipt.pdf');
allowed('officer retires cash with a receipt', await spend(off, c1, 900, 100));
allowed('cash is handed out again after retiring', await upd(fin, 'cash_advances', c2, { status: 'Issued' }));
allowed('no receipt needed when nothing was spent', await spend(off, c2, 0, 50));
denied('spending cannot be added later without a receipt', await upd(off, 'cash_advances', c2, { amount_spent: 40 }));

// Steps, comments, folder intake and automation.
for (const t of ['work_steps', 'shipment_steps', 'comments', 'import_runs', 'shipment_facts']) {
  denied(`anonymous sees no ${t}`, await nobody.from(t).select('*'));
  denied(`stranger sees no ${t}`, await stranger.from(t).select('*'));
}
for (const [who, c] of [['anonymous', nobody], ['stranger', stranger], ['viewer', view]]) {
  const n = (await mgr.from('shipments').select('id', { count: 'exact', head: true })).count;
  const x = await c.rpc('intake_save', { p: { customer_id: ship.customer_id, service_type: 'Import', file: {}, containers: [], documents: [] } });
  check(`${who} cannot save a folder`, !!x.error && (await mgr.from('shipments').select('id', { count: 'exact', head: true })).count === n, JSON.stringify(x));
  denied(`${who} cannot comment`, await c.from('comments').insert({ shipment_id: ship.id, body: 'x' }).select());
  denied(`${who} cannot touch a step`, await c.from('shipment_steps').insert({ shipment_id: ship.id, step: 'cleared' }).select());
}
r = await off.from('comments').insert({ shipment_id: ship.id, body: 'Security test', created_by: ship.id }).select().single();
check('a comment always carries the real author', !r.error && r.data.created_by !== ship.id, r.error?.message);
denied('comments cannot be changed afterwards', await off.from('comments').update({ body: 'y' }).eq('id', r.data?.id).select());
denied('officer cannot change the steps', await off.from('work_steps').update({ due_hours: 1 }).eq('key', 'cleared').select());
denied('officer cannot record an import', await off.from('import_runs').insert({ file_name: 'x' }).select());
const priced = await off.rpc('reprice_customer', { p_customer_id: ship.customer_id });
check('officer cannot run a price list over open files', !!priced.error || !priced.data, JSON.stringify(priced));
const priceTry = await off.from('customers').update({ rate_card: { currency: 'USD', revenue: { per20: 1 } } }).eq('id', ship.customer_id).select();
check('officer cannot change a price list', !!priceTry.error || !priceTry.data?.length || priceTry.data[0].rate_card?.revenue?.per20 !== 1, JSON.stringify(priceTry.data?.[0]?.rate_card));
// A folder save must not be a way around the other rules.
const fold = (p) => off.rpc('intake_save', { p: { customer_id: ship.customer_id, service_type: 'Import', file: crew, containers: [], documents: [], ...p } });
r = await fold({ file: { ...crew, cargo_description: 'Folder test', status: 'Closed', archived: true, file_ref: 'FAKE-2', quoted_amount: 1 }, payment: { amount: 10, payee: 'x', payee_type: 'Customs', status: 'Paid', approved_by: ship.id } });
const saved = r.data && (await mgr.from('shipments').select('status, archived, file_ref').eq('id', r.data.id).single()).data;
check('a folder cannot set stage, number or archive', r.error ? true : /^CNX-IMP/.test(saved.file_ref) && !saved.archived && saved.status !== 'Closed', JSON.stringify(saved ?? r.error));
r = r.error ? await fold({ payment: { amount: 10, payee: 'x', payee_type: 'Customs', status: 'Paid' } }) : r;
const paid = (await mgr.from('payment_requests').select('status, approved_by').eq('shipment_id', r.data?.id)).data;
check('a folder only makes a draft payment', paid?.length === 1 && paid[0].status === 'Draft' && !paid[0].approved_by, JSON.stringify(paid ?? r.error));
r = await fold({ documents: [{ doc_type: 'Other', file_path: null, file_name: 'ghost.pdf', sha256: 'nothing' }] });
check('a folder cannot file a paper that was not uploaded', !!r.error, JSON.stringify(r.data));
// Who is responsible, what happens next, and proof of every status change.
const open = (c, extra) => c.from('shipments').insert({ customer_id: ship.customer_id, service_type: 'Import', file_ref: '', ...extra }).select().single();
const past = async (id) => (await mgr.from('milestones').select('*').eq('shipment_id', id).order('changed_at', { ascending: false }).order('created_at', { ascending: false })).data;
denied('a file needs an officer', await open(off, { desk_lead_id: crew.desk_lead_id }));
r = await open(off, { assigned_officer_id: crew.assigned_officer_id });
check('the only lead of the desk is filled in', r.data?.desk_lead_id === crew.desk_lead_id, r.error?.message);
denied('an officer cannot be the desk lead', await open(off, { ...crew, desk_lead_id: pid('export.officer') }));
denied('a desk without one clear lead must choose', await open(off, { ...crew, service_type: 'Warehouse', desk_lead_id: null }));
denied('an officer cannot avoid this with a register number', await open(off, { register_no: `T-${Date.now()}` }));
denied('a new file cannot start at a later stage without a reason', await open(off, { ...crew, status: 'Released' }));
const f1 = r.data;
check('a new file has an action, a person and a date', !!f1?.next_action && f1.next_action_owner_id === crew.assigned_officer_id && !!f1.next_action_due, JSON.stringify(f1));
denied('the officer cannot be removed', await upd(mgr, 'shipments', f1.id, { assigned_officer_id: null }));
denied('the desk lead cannot be removed', await upd(mgr, 'shipments', f1.id, { desk_lead_id: null }));
allowed('the officer can be changed', await upd(mgr, 'shipments', f1.id, { assigned_officer_id: pid('export.officer') }));
r = await upd(off, 'shipments', f1.id, { next_action: 'Call the customer', next_action_owner_id: null, next_action_due: null });
check('a typed action always gets a person and a date', r.data?.[0]?.next_action === 'Call the customer' && !!r.data[0].next_action_owner_id && !!r.data[0].next_action_due, JSON.stringify(r.error ?? r.data));
r = await upd(off, 'shipments', f1.id, { next_action: null }); check('clearing it lets the system fill it', !!r.data?.[0]?.next_action && r.data[0].next_action_auto, JSON.stringify(r.error ?? r.data));
denied('status cannot change without a reason', await upd(off, 'shipments', f1.id, { status: 'Documentation in Progress' }));
denied('spaces are not a reason', await upd(off, 'shipments', f1.id, { status: 'Documentation in Progress', status_note: '   ' }));
denied('a date that moves the file needs a reason', await upd(off, 'shipments', f1.id, { boe_submitted_on: '2026-12-01' }));
check('moving without a reason is refused', !!(await off.rpc('advance_shipment', { p_shipment_id: f1.id, p_status: 'Documentation in Progress' })).error);
r = await upd(off, 'shipments', f1.id, { boe_submitted_on: '2026-12-01', status_note: 'BOE lodged' });
check('a reason moves the file and is kept in the history', r.data?.[0]?.status === 'Documentation in Progress' && r.data[0].status_note === null && (await past(f1.id))[0].note === 'BOE lodged', JSON.stringify(r.error ?? r.data));
allowed('a date that does not move the file needs none', await upd(off, 'shipments', f1.id, { eta: '2026-12-20' }));
const paper = async (sid, file_path) => (await off.from('documents').insert({ shipment_id: sid, doc_type: 'Other', status: 'Received', file_path }).select().single()).data.id;
const [mine, foreign, empty] = [await paper(f1.id, 'x/proof.pdf'), await paper(ship.id, 'x/other.pdf'), await paper(f1.id, null)];
const move = (doc) => off.rpc('advance_shipment', { p_shipment_id: f1.id, p_status: 'Released', p_evidence_file_id: doc });
check('a paper of another file is not evidence', !!(await move(foreign)).error);
check('a paper without a file is not evidence', !!(await move(empty)).error);
r = await move(mine); check('a file alone is enough evidence', !r.error && (await past(f1.id))[0].evidence_file_id === mine, r.error?.message);
const m1 = (await past(f1.id))[0];
denied('the status history cannot be changed', await upd(mgr, 'milestones', m1.id, { note: 'rewritten' }));
denied('nor added to without proof', await off.from('milestones').insert({ shipment_id: f1.id, status_from: 'Released', status_to: 'Delivered' }).select());
denied('going back needs a reason too', await upd(off, 'shipments', f1.id, { cleared_on: null }));
// What the system does by itself says why.
const f2 = (await open(off, crew)).data;
await off.from('documents').insert({ shipment_id: f2.id, doc_type: 'Bill of Lading', status: 'Received', file_path: 'x/bl.pdf' });
let h = (await past(f2.id))[0]; check('the first paper starts the work and is the evidence', h.status_to === 'Documents Pending' && !!h.evidence_file_id && /Bill of Lading received. Still missing: Commercial Invoice/.test(h.note), JSON.stringify(h));
const duty = (await off.from('payment_requests').insert({ shipment_id: f2.id, payee: 'GRA', payee_type: 'Customs', amount: 100, status: 'Submitted' }).select().single()).data;
await upd(lead, 'payment_requests', duty.id, { status: 'Approved' }); r = await upd(fin, 'payment_requests', duty.id, { status: 'Paid' });
h = (await past(f2.id))[0]; check('paid duty moves the file and says so', !r.error && h.status_to === 'Clearance in Progress' && /GRA/.test(h.note), JSON.stringify(r.error ?? h));
await off.from('containers').insert({ shipment_id: f2.id, container_no: 'MSKU7654321' });
r = await off.from('containers').update({ gated_out_at: new Date().toISOString() }).eq('shipment_id', f2.id).select();
h = (await past(f2.id))[0]; check('the last container out clears the file and says so', !r.error && h.status_to === 'Released' && /MSKU7654321/.test(h.note), JSON.stringify(r.error ?? h));
r = await off.from('transport_jobs').insert({ shipment_id: f2.id, transporter: 'Test Haulage', truck_no: 'GT 1-26' }).select().single();
r = await upd(off, 'transport_jobs', r.data.id, { status: 'Delivered', delivered_at: new Date().toISOString() });
h = (await past(f2.id))[0]; check('the last truck delivers the file and says so', !r.error && h.status_to === 'Delivered' && /GT 1-26/.test(h.note), JSON.stringify(r.error ?? h));
r = await fin.from('invoices').insert({ shipment_id: f2.id, invoice_no: `T-${Date.now()}`, amount: 10, status: 'Issued' }).select();
h = (await past(f2.id))[0]; check('the invoice moves the file and says so', !r.error && h.status_to === 'Invoiced' && /issued/.test(h.note), JSON.stringify(r.error ?? h));
r = await upd(off, 'shipments', f2.id, { status: 'Closed', status_note: 'All paid' }); check('a closed file has no next action', r.data?.[0]?.status === 'Closed' && !r.data[0].next_action, JSON.stringify(r.error ?? r.data));
// Two files in one save each keep their own history.
const two = [(await open(off, crew)).data.id, (await open(off, crew)).data.id];
r = await off.from('shipments').update({ boe_submitted_on: '2026-12-02', status_note: 'Both lodged' }).in('id', two).select();
check('two files at once both keep the reason', !r.error && (await past(two[0]))[0].note === 'Both lodged' && (await past(two[1]))[0].note === 'Both lodged', r.error?.message);
r = await open(mgr, { register_no: `T-${Date.now()}`, status: 'Documentation in Progress', boe_submitted_on: '2026-11-01' });
check('the Excel register still comes in, with its reason', !r.error && !!r.data.next_action_owner_id && !!r.data.next_action_due && /register/.test((await past(r.data.id))[0].note), JSON.stringify(r.error ?? r.data));
r = await fold({ file: { ...crew, boe_submitted_on: '2026-12-03' }, documents: [{ doc_type: 'Declaration', file_path: 'intake/x.pdf', file_name: 'boe 12.pdf', sha256: `t${Date.now()}` }] });
check('a folder brings its papers as the reason', !r.error && (await past(r.data.id)).some((x) => x.status_to === 'Documentation in Progress' && /boe 12\.pdf/.test(x.note)), JSON.stringify(r.error ?? r.data));
r = await fold({ file: {} }); check('a folder needs an officer as well', !!r.error, JSON.stringify(r.data));
// The 14 statuses, one after the other, set by what the team records.
const stages = 'New|Documents Pending|Documentation in Progress|Assessment Completed|Payment Pending|Clearance in Progress|Release Pending|Released|Transport Arranged|In Transit|Delivered|Invoicing Pending|Invoiced|Closed'.split('|');
const at = async (id) => (await mgr.from('shipments').select('*').eq('id', id).single()).data;
const is = async (what, id, want, step) => { const s = await at(id); check(what, s.status === want && (!step || s.next_step === step), `${s.status}, next ${s.next_step}`); };
const add = async (c, table, row) => { const x = await c.from(table).insert(row).select().single(); if (x.error) check(`add ${table}`, false, x.error.message); return x.data?.id; };
const f3 = (await open(off, crew)).data.id; await is('a file starts as New', f3, 'New');
for (const t of ['Bill of Lading', 'Commercial Invoice', 'Packing List']) await add(off, 'documents', { shipment_id: f3, doc_type: t, status: 'Received', file_path: `x/${t}.pdf` });
await is('all papers in', f3, 'Documentation in Progress', 'pre_alert');
await upd(off, 'shipments', f3, { permits_applied_on: '2026-12-01', permits_approved_on: '2026-12-02', boe_submitted_on: '2026-12-03' });
await is('after the BOE the assessment comes next', f3, 'Documentation in Progress', 'boe_assessed');
const pay3 = await add(off, 'payment_requests', { shipment_id: f3, payee: 'GRA', payee_type: 'Customs', amount: 50, status: 'Draft' });
await upd(off, 'shipments', f3, { boe_assessed_on: '2026-12-04', status_note: 'Assessed' }); await is('assessed; a draft request changes nothing', f3, 'Assessment Completed', 'duty_paid');
await upd(off, 'payment_requests', pay3, { status: 'Submitted' }); await is('duty requested', f3, 'Payment Pending', 'duty_paid');
await upd(lead, 'payment_requests', pay3, { status: 'Approved' }); await upd(fin, 'payment_requests', pay3, { status: 'Paid' }); await is('duty paid', f3, 'Clearance in Progress', 'arrived');
const line3 = await add(off, 'payment_requests', { shipment_id: f3, payee: 'MSC', payee_type: 'Shipping Line', amount: 20, status: 'Submitted' });
await upd(lead, 'payment_requests', line3, { status: 'Approved' }); await upd(fin, 'payment_requests', line3, { status: 'Paid' });
await is('line paid as well', f3, 'Release Pending', 'arrived');
const job3 = await add(off, 'transport_jobs', { shipment_id: f3, transporter: 'Haul', truck_no: 'GT 3-26' }); await is('a truck booked early does not release the file', f3, 'Release Pending');
await upd(off, 'shipments', f3, { cleared_on: '2026-12-06', status_note: 'Gate pass 9' }); await is('released with a truck booked', f3, 'Transport Arranged', 'delivered');
await upd(off, 'transport_jobs', job3, { status: 'Dispatched' }); await is('truck on the road', f3, 'In Transit', 'delivered');
await upd(off, 'transport_jobs', job3, { status: 'Delivered', delivered_at: new Date().toISOString() }); await is('truck delivered', f3, 'Delivered', 'invoiced');
const inv3 = await add(fin, 'invoices', { shipment_id: f3, invoice_no: `T3-${Date.now()}`, amount: 10, status: 'Draft' }); await is('draft invoice', f3, 'Invoicing Pending', 'invoiced');
await upd(fin, 'invoices', inv3, { status: 'Issued' }); await is('invoice issued', f3, 'Invoiced', 'closed');
await upd(off, 'shipments', f3, { status: 'Closed', status_note: 'Done' });
h = (await past(f3)).reverse();
check('all 14 statuses are in the history, in order, with proof', h.map((x) => x.status_to).join() === stages.join() && h.slice(1).every((x) => x.note || x.evidence_file_id) && h.every((x, i) => x.stage === i + 1), h.map((x) => `${x.stage} ${x.status_to}`).join());
// Things done in another order, and taken back.
const f4 = (await open(off, crew)).data.id;
allowed('the line can be paid before the duty', await upd(off, 'shipments', f4, { line_paid_on: '2026-12-01' })); await is('that alone does not move the file', f4, 'New', 'pre_alert');
await add(off, 'payment_requests', { shipment_id: f4, payee: 'GRA', payee_type: 'Customs', amount: 5, status: 'Submitted' }); await is('duty asked before the assessment waits', f4, 'New');
await upd(off, 'shipments', f4, { boe_submitted_on: '2026-12-02', boe_assessed_on: '2026-12-02', status_note: 'Same day' }); await is('and counts once it is assessed', f4, 'Payment Pending', 'duty_paid');
await upd(off, 'shipments', f4, { duty_paid_on: '2026-12-03', status_note: 'Receipt 1' }); await is('both paid', f4, 'Release Pending', 'arrived');
denied('undoing the line needs a reason', await upd(off, 'shipments', f4, { line_paid_on: null }));
await upd(off, 'shipments', f4, { line_paid_on: null, status_note: 'Cheque returned' }); await is('undoing the line goes one back', f4, 'Clearance in Progress', 'arrived');
denied('paying the line again needs a reason', await upd(off, 'shipments', f4, { line_paid_on: '2026-12-05' }));
const byHand = async (x, say) => { r = await off.rpc('advance_shipment', { p_shipment_id: f4, p_status: x, p_note: `${say} ${x}` }); const s = await at(f4); if (r.error || s.status !== x) check(`${say} ${x}`, false, r.error?.message ?? s.status); };
for (const x of stages.slice(6)) await byHand(x, 'by hand to');
let s4 = await at(f4); check('every later status can be chosen by hand', s4.status === 'Closed' && !!s4.closed_at && !!s4.cleared_on && !!s4.line_paid_on);
for (const x of stages.slice(0, 13).reverse()) await byHand(x, 'back to');
s4 = await at(f4); check('going back takes the later dates out', s4.status === 'New' && !['closed_at', 'invoiced_at', 'delivered_at', 'cleared_on', 'duty_paid_on', 'line_paid_on', 'boe_assessed_on', 'boe_submitted_on'].some((k) => s4[k]), JSON.stringify(s4));
const f5 = (await open(off, { ...crew, service_type: 'Transport' })).data.id; const job5 = await add(off, 'transport_jobs', { shipment_id: f5, transporter: 'Haul' });
await is('a transport file needs no release', f5, 'Transport Arranged', 'trucks_received');
await add(fin, 'invoices', { shipment_id: f5, invoice_no: `T5-${Date.now()}`, amount: 10, status: 'Issued' }); await is('an early invoice does not skip the delivery', f5, 'Transport Arranged');
await upd(off, 'transport_jobs', job5, { status: 'In transit' }); await is('transport on the road', f5, 'In Transit', 'delivered');
console.log(bad ? `${bad} FAILED` : 'all passed'); process.exit(bad ? 1 : 0);
