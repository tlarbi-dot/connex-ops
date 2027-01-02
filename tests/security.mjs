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

// A customer without a price list, so the discount limit does not hold back the invoices of the other checks.
const { data: ship } = await mgr.from('shipments').select('id, customer_id, customers!inner(rate_card)').eq('service_type', 'Import').eq('archived', false).eq('customers.rate_card', '{}').order('created_at').order('id').limit(1).single();
const { data: people } = await mgr.from('profiles').select('id, email, role');
const pid = (e) => people.find((p) => p.email === e + '@example.com').id;
let ids = 0;
const newId = () => `T-${Date.now()}-${++ids}`;
const crew = { assigned_officer_id: pid('import.officer'), desk_lead_id: pid('import.lead'),
  get register_no() { return newId(); } };                                                          // another Shipment ID each time it is used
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
denied('stranger cannot open a shipment', await stranger.from('shipments').insert({ customer_id: ship.customer_id, service_type: 'Import', ...crew }).select());
denied('stranger cannot activate themselves', await stranger.from('profiles').update({ active: true }).eq('user_id', su.data.user.id).select());
denied('stranger cannot upload', await stranger.storage.from('documents').upload('x/stranger.txt', new Blob(['x'])));
check('stranger cannot list documents', !(await stranger.storage.from('documents').list('')).data?.length);

denied('viewer cannot edit a shipment', await upd(view, 'shipments', ship.id, { next_action: 'x' }));
denied('viewer cannot open a shipment', await view.from('shipments').insert({ customer_id: ship.customer_id, service_type: 'Import', ...crew }).select());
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
r = await ask(off, 500, { currency: 'USD' }); denied('foreign currency counts: USD 500 is over 5,000 GHS', await upd(lead, 'payment_requests', r.data.id, { status: 'Approved' }));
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
denied('a file needs an officer', await open(off, { register_no: newId(), desk_lead_id: crew.desk_lead_id }));
r = await open(off, { register_no: newId(), assigned_officer_id: crew.assigned_officer_id });
check('the only lead of the desk is filled in', r.data?.desk_lead_id === crew.desk_lead_id, r.error?.message);
denied('an officer cannot be the desk lead', await open(off, { ...crew, desk_lead_id: pid('export.officer') }));
denied('a desk without one clear lead must choose', await open(off, { ...crew, service_type: 'Warehouse', desk_lead_id: null }));
denied('an officer cannot avoid this with a register number', await open(off, { register_no: newId(), register_status: 'Cleared' }));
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
r = await open(mgr, { register_no: newId(), register_status: 'BOE', status: 'Documentation in Progress', boe_submitted_on: '2026-11-01' });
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

// ── The five new roles: what each may do, and what it may not ─────────────
const join = async (name, role) => {
  const email = `${name}@example.com`;
  if (!people.some((p) => p.email === email)) {
    const x = await mgr.from('profiles').insert({ full_name: `Sample ${role}`, email, role, desk: role === 'Invoicing Officer' ? 'Finance' : 'Support', active: true });
    if (x.error) throw x.error;
    const u = await system.auth.admin.createUser({ email, password: process.env.TEST_PASSWORD, email_confirm: true });
    if (u.error) throw u.error;
  }
  return as(email);
};
const [stl, doc, cs, clerk, inv] = await Promise.all([['team.leader', 'Support Team Leader'], ['documentation', 'Documentation Officer'], ['customer.service', 'Customer Service Officer'], ['field.clerk', 'Field Clerk'], ['invoicing', 'Invoicing Officer']].map((x) => join(...x)));
const team = { 'team leader': stl, documentation: doc, 'customer service': cs, 'field clerk': clerk, invoicing: inv };
const { data: now } = await mgr.from('profiles').select('id, email'); const nid = (n) => now.find((p) => p.email === `${n}@example.com`).id;
const refused = (name, r, why) => check(name, !!r.error && why.test(r.error.message), r.error?.message ?? 'it was accepted');
const withPrice = (await open(off, { ...crew, quoted_amount: 9000, estimated_cost: 6000 })).data, fid = withPrice.id;
const cost = await add(off, 'cost_lines', { shipment_id: fid, category: 'Transport', estimated_amount: 700, actual_amount: 650 });
const job = await add(off, 'transport_jobs', { shipment_id: fid, transporter: 'Clerk Haul', rate: 4321 });
const inv6 = await add(fin, 'invoices', { shipment_id: fid, invoice_no: `T6-${Date.now()}`, amount: 9000, status: 'Draft' });
const pickCols = async (id, cols) => (await mgr.from('shipments').select(cols).eq('id', id).single()).data;

// Nobody in the five approves or pays, even when a limit is typed in for them.
const { data: roleLimits } = await md.from('settings').select('value').eq('key', 'authority.payment_request').single();
const generous = { ...roleLimits.value.limits, 'Support Team Leader': null, 'Documentation Officer': null, 'Customer Service Officer': null, 'Field Clerk': null, 'Invoicing Officer': null };
allowed('the MD types in limits for the new roles', await md.from('settings').update({ value: { ...roleLimits.value, limits: generous } }).eq('key', 'authority.payment_request').select());
const topay = (await ask(off, 100, { shipment_id: fid })).data.id, payable = (await ask(off, 90, { shipment_id: fid })).data.id;
await upd(mgr, 'payment_requests', payable, { status: 'Approved' });
const theirs = (await off.from('cash_advances').insert({ shipment_id: fid, officer_id: pid('export.officer'), amount: 50, purpose: 'Roles test' }).select().single()).data?.id;
for (const [n, c] of Object.entries(team)) {
  denied(`${n} cannot approve a payment`, await upd(c, 'payment_requests', topay, { status: 'Approved' }));
  denied(`${n} cannot reject a payment`, await upd(c, 'payment_requests', topay, { status: 'Rejected', rejected_reason: 'x' }));
  denied(`${n} cannot pay`, await upd(c, 'payment_requests', payable, { status: 'Paid', payment_method: 'Cash' }));
  if (theirs) denied(`${n} cannot approve cash`, await upd(c, 'cash_advances', theirs, { approved_by: nid('team.leader') }));
  denied(`${n} cannot change a price list`, await upd(c, 'customers', ship.customer_id, { rate_card: { currency: 'USD', revenue: { per20: 1 } } }));
  denied(`${n} cannot change the limits`, await c.from('settings').update({ value: 1 }).eq('key', 'cash_advance_retire_hours').select());
  denied(`${n} cannot change staff`, await upd(c, 'profiles', nid('viewer'), { role: 'Officer' }));
  denied(`${n} cannot promote themselves`, await c.from('profiles').update({ role: 'Managing Director' }).neq('role', 'Viewer').select());
  denied(`${n} cannot archive a file`, await upd(c, 'shipments', fid, { archived: true }));
  denied(`${n} cannot delete`, await c.from('comments').delete().eq('shipment_id', fid).select());
  denied(`${n} cannot read the audit log`, await c.from('audit_log').select('id').limit(1));
  allowed(`${n} can comment`, await c.from('comments').insert({ shipment_id: fid, body: `From ${n}` }).select());
  allowed(`${n} can report a problem`, await c.from('exceptions').insert({ shipment_id: fid, type: 'Delay', description: `From ${n}`, raised_by: nid('viewer') }).select());
  allowed(`${n} can see the files`, await c.from('shipment_facts').select('id').eq('id', fid));
  if (c !== clerk) allowed(`${n} can see the price`, { data: ((await c.from('shipments').select('quoted_amount').eq('id', fid)).data ?? []).filter((x) => x.quoted_amount === 9000) });
}
await md.from('settings').update({ value: roleLimits.value }).eq('key', 'authority.payment_request');
const s6 = await pickCols(fid, 'status, archived'); check('the file is still open', !s6.archived);

// Support Team Leader: works on every file and shares out the work.
r = await open(stl, crew); allowed('team leader opens a file', r); const f7 = r.data.id;
allowed('team leader gives the next action to a clerk', await stl.from('shipments').update({ next_action_owner_id: nid('field.clerk') }).in('id', [fid, f7]).select());
allowed('team leader changes the officer', await upd(stl, 'shipments', f7, { assigned_officer_id: nid('documentation') }));
check('team leader moves the status', !(await stl.rpc('advance_shipment', { p_shipment_id: f7, p_status: 'Documents Pending', p_note: 'by hand' })).error);
allowed('team leader asks for a payment', await ask(stl, 10, { shipment_id: f7 }).then((x) => ({ ...x, data: x.data && [x.data] })));
refused('team leader cannot raise an invoice', await stl.from('invoices').insert({ shipment_id: f7, invoice_no: `X-${Date.now()}`, amount: 1 }).select(), /Only invoicing/);
refused('team leader cannot supervise a file as desk lead', await upd(stl, 'shipments', f7, { desk_lead_id: nid('team.leader') }), /desk lead must be/);

// Documentation: papers, permits and BOE.
const addPaper = (c, extra = {}) => c.from('documents').insert({ shipment_id: f7, doc_type: 'Permit', status: 'Received', ...extra }).select().single();
r = await addPaper(doc); allowed('documentation adds a paper', r); const pap = r.data.id;
allowed('documentation verifies a paper', await upd(doc, 'documents', pap, { status: 'Verified' }));
allowed('documentation records the BOE', await upd(doc, 'shipments', f7, { declaration_no: 'C 1', boe_submitted_on: '2026-12-02', status_note: 'Lodged' }));
allowed('documentation fills in the DO, the UCL and the ICUMS status', await upd(doc, 'shipments', f7, { do_no: 'DO1', do_valid_until: '2026-12-20', ucl_on: '2026-12-10', ucl_cleared_on: '2026-12-11', icums_status: 'cleared UCL', icums_checked_at: new Date().toISOString() }));
check('the BOE moves the file', (await pickCols(f7, 'status')).status === 'Documentation in Progress');
allowed('documentation starts its own step', await doc.from('shipment_steps').upsert({ shipment_id: f7, step: 'permits_applied', started_at: new Date().toISOString() }, { onConflict: 'shipment_id,step' }).select());
refused('documentation cannot start a delivery', await doc.from('shipment_steps').upsert({ shipment_id: f7, step: 'delivered', started_at: new Date().toISOString() }, { onConflict: 'shipment_id,step' }).select(), /cannot record this step/);
for (const [n, v] of Object.entries({ 'the price': { quoted_amount: 1 }, 'duty paid': { duty_paid_on: '2026-12-03', status_note: 'x' }, 'the officer': { assigned_officer_id: pid('import.officer') }, 'the status': { status: 'Closed', status_note: 'x' }, delivery: { delivered_at: '2026-12-03', status_note: 'x' }, 'the customer': { customer_id: fid } }))
  refused(`documentation cannot change ${n}`, await upd(doc, 'shipments', f7, v), /cannot change this/);
denied('documentation cannot open a file', await open(doc, crew));
denied('documentation cannot ask for a payment', await ask(doc, 5));
r = await doc.from('containers').insert({ shipment_id: f7, container_no: 'MSKU7654321', seal_no: 'S1' }).select().single(); allowed('documentation adds a container', r);
denied('but does not change it or record it out of the port', await upd(doc, 'containers', r.data.id, { seal_no: 'S2', gated_out_at: new Date().toISOString() }));
denied('nor add one that already left the port', await doc.from('containers').insert({ shipment_id: f7, container_no: 'MSKU1234565', gated_out_at: new Date().toISOString() }).select());
allowed('documentation fills in the arrival date', await upd(doc, 'shipments', f7, { ata: '2026-12-01' }));
denied('customer service cannot add a container', await cs.from('containers').insert({ shipment_id: f7, container_no: 'MSKU1234565' }).select());
allowed('documentation books a cost', await doc.from('cost_lines').insert({ shipment_id: f7, category: 'Other', description: 'Test', actual_amount: 1 }).select());
denied('documentation cannot change a customer', await upd(doc, 'customers', ship.customer_id, { phone: '1' }));

// Customer Service: customers, comments, asking for papers.
r = await cs.from('customers').insert({ name: `Test Customer ${Date.now()}` }).select().single(); allowed('customer service adds a customer', r);
allowed('customer service changes a customer', await upd(cs, 'customers', r.data.id, { phone: '030' }));
r = await addPaper(cs, { status: 'Missing' }); allowed('customer service asks for a paper', r);
allowed('customer service records that it came in', await upd(cs, 'documents', r.data.id, { status: 'Received' }));
refused('customer service cannot verify it', await upd(cs, 'documents', r.data.id, { status: 'Verified' }), /verify or reject/);
refused('customer service cannot archive a paper', await upd(cs, 'documents', pap, { archived: true }), /already in/);
allowed('customer service notes who the file waits for', await upd(cs, 'shipments', f7, { waiting_on: 'Customer', blocked_reason: 'Permit' }));
refused('customer service cannot change the BOE', await upd(cs, 'shipments', f7, { declaration_no: 'C 2' }), /cannot change this/);
refused('customer service cannot change the DO number', await upd(cs, 'shipments', f7, { do_no: 'DO2' }), /cannot change this/);
denied('customer service cannot open a file', await open(cs, crew));
denied('customer service cannot add a truck', await cs.from('transport_jobs').insert({ shipment_id: f7, transporter: 'X' }).select());

// Field Clerk: containers, trucks, deliveries, photos, own cash. No prices anywhere.
for (const t of ['shipments', 'customers', 'transport_jobs', 'cost_lines', 'invoices', 'payment_requests']) denied(`field clerk cannot read ${t}`, await clerk.from(t).select('*').limit(1));
const blind = (await clerk.rpc('field_files', { p_id: fid })).data?.[0], seen = JSON.stringify([blind, (await clerk.rpc('field_trucks', { p_shipment_id: fid })).data, (await clerk.rpc('field_customers')).data, (await clerk.from('open_shipments_overview').select('*').eq('id', fid)).data, (await clerk.from('shipment_facts').select('*').eq('id', fid)).data]);
check('field clerk reads the file', blind?.file_ref === withPrice.file_ref);
check('without any amount', !/9000|6000|4321|3000|"per20":/.test(seen.replace(/[0-9a-f]{8}(-[0-9a-f]{4,12}){4}|\d{4}-\d\d-\d\dT[^"]*/g, '')) && ['quoted_amount', 'estimated_cost', 'actual_cost', 'invoiced_amount', 'margin'].every((k) => blind[k] === null), seen.slice(0, 200));
for (const [n, c] of [['viewer', view], ['officer', off], ['nobody', nobody]]) denied(`${n} gets nothing from the clerk's list`, await c.rpc('field_files'));
r = await clerk.from('containers').insert({ shipment_id: fid, container_no: 'MSKU1234565', discharge_date: '2026-12-01', free_days: 7 }).select().single(); allowed('field clerk adds a container', r);
allowed('field clerk records it out of the port', await upd(clerk, 'containers', r.data.id, { gated_out_at: new Date().toISOString() }));
check('customs cleared follows by itself', !!(await pickCols(fid, 'cleared_on')).cleared_on);
check('field clerk books a truck', !(await clerk.from('transport_jobs').insert({ shipment_id: f7, transporter: 'Clerk Trucks' })).error);
check('but not with a price', !!(await clerk.from('transport_jobs').insert({ shipment_id: f7, transporter: 'Clerk Trucks', rate: 5 })).error);
r = await clerk.from('documents').insert({ shipment_id: fid, doc_type: 'POD', status: 'Received', uploaded_by: nid('field.clerk'), file_path: `intake/${crypto.randomUUID()}-pod.jpg`, file_name: 'pod.jpg' }).select().single(); allowed('field clerk adds a delivery photo', r);
check('a truck needs proof from the same file', !!(await clerk.rpc('field_truck_step', { p_id: job, p_status: 'Delivered', p_pod_doc_id: pap })).error);
check('field clerk records the delivery', !(await clerk.rpc('field_truck_step', { p_id: job, p_status: 'Delivered', p_pod_doc_id: r.data.id })).error);
const j6 = (await mgr.from('transport_jobs').select('*').eq('id', job).single()).data; check('the truck keeps its price and proof', j6.status === 'Delivered' && j6.rate === 4321 && j6.pod_doc_id === r.data.id && !!j6.delivered_at);
check('the file is delivered', !!(await pickCols(fid, 'delivered_at')).delivered_at);
for (const [n, c] of [['documentation', doc], ['customer service', cs], ['invoicing', inv], ['viewer', view]]) check(`${n} cannot move a truck`, !!(await c.rpc('field_truck_step', { p_id: job, p_status: 'Planned' })).error);
denied('field clerk cannot change the file', await upd(clerk, 'shipments', fid, { next_action: 'x' }));
const secret = await addPaper(off, { doc_type: 'Assessment', shipment_id: fid }), backing = await addPaper(off, { doc_type: 'Other', shipment_id: fid }), plain = await addPaper(off, { doc_type: 'Delivery Order', shipment_id: fid });
await ask(off, 20, { shipment_id: fid, supporting_doc_id: backing.data.id });
denied('field clerk cannot open the duty assessment', await clerk.from('documents').select('id').eq('id', secret.data.id));
denied('field clerk cannot open the paper behind a payment', await clerk.from('documents').select('id').eq('id', backing.data.id));
allowed('field clerk opens the delivery order', await clerk.from('documents').select('id').eq('id', plain.data.id));
denied('field clerk cannot ask for a payment', { error: (await clerk.from('payment_requests').insert({ shipment_id: fid, payee: 'x', payee_type: 'Other', amount: 1 })).error, data: null });
r = await clerk.from('cash_advances').insert({ shipment_id: fid, officer_id: nid('field.clerk'), amount: 40, purpose: 'Port pass' }).select().single(); allowed('field clerk asks for cash', r); const mycash = r.data?.id;
denied('but not for someone else', await clerk.from('cash_advances').insert({ shipment_id: fid, officer_id: pid('import.officer'), amount: 40, purpose: 'x' }).select());
check('field clerk sees only their own cash', ((await clerk.from('cash_advances').select('officer_id')).data ?? []).every((x) => x.officer_id === nid('field.clerk')));
await upd(mgr, 'cash_advances', mycash, { approved_by: nid('ops.manager') }); await upd(fin, 'cash_advances', mycash, { status: 'Issued' });
r = await addPaper(clerk, { doc_type: 'Receipt', shipment_id: fid, uploaded_by: nid('field.clerk'), file_path: `intake/${crypto.randomUUID()}-receipt.jpg`, file_name: 'receipt.jpg' }); allowed('field clerk adds a receipt', r);
allowed('and links it to their cash', await clerk.from('cash_advance_receipts').insert({ cash_advance_id: mycash, document_id: r.data.id }).select());
r = await upd(clerk, 'cash_advances', mycash, { amount_spent: 40, balance_returned: 0, retired_at: new Date().toISOString() }); check('field clerk retires their cash', r.data?.[0]?.status === 'Retired', r.error?.message);
const f8 = (await open(off, crew)).data.id; const dutyAsk = (await ask(off, 777, { shipment_id: f8, payee_type: 'Customs' })).data.id; await upd(mgr, 'payment_requests', dutyAsk, { status: 'Approved' }); await upd(fin, 'payment_requests', dutyAsk, { status: 'Paid', payment_method: 'Bank' });
check('the history hides the amount paid from a field clerk', / 777\b/.test(JSON.stringify(await past(f8))) && !/ 777\b/.test(JSON.stringify((await clerk.from('milestones').select('note').eq('shipment_id', f8)).data)));

// Invoicing: cost lines and invoices.
allowed('invoicing changes a cost', await upd(inv, 'cost_lines', cost, { actual_amount: 640 }));
allowed('invoicing saves the totals', await upd(inv, 'shipments', fid, { actual_cost: 640, invoiced_amount: 9000 }));
allowed('invoicing issues the invoice', await upd(inv, 'invoices', inv6, { status: 'Issued' }));
check('the file is invoiced', (await pickCols(fid, 'status')).status === 'Invoiced');
r = await inv.from('invoices').insert({ shipment_id: f7, invoice_no: `T7-${Date.now()}`, amount: 5 }).select().single(); allowed('invoicing raises an invoice', r);
refused('invoicing cannot record money received', await upd(inv, 'invoices', inv6, { amount_paid: 9000 }), /money received/);
refused('invoicing cannot mark it paid', await upd(inv, 'invoices', inv6, { status: 'Paid' }), /money received/);
allowed('finance can', await upd(fin, 'invoices', inv6, { amount_paid: 9000 }));
refused('invoicing cannot change the quoted price', await upd(inv, 'shipments', fid, { quoted_amount: 1 }), /cannot change this/);
denied('invoicing cannot ask for a payment', await ask(inv, 5));
denied('invoicing cannot change a container', await inv.from('containers').update({ seal_no: 'x' }).eq('shipment_id', fid).select());
denied('invoicing cannot change a customer', await upd(inv, 'customers', ship.customer_id, { phone: '1' }));
// A handover is confirmed by whoever receives it.
const hand = await add(off, 'handovers', { shipment_id: f7, from_user: pid('import.officer'), to_user: nid('invoicing'), checklist: [] });
denied('someone else cannot confirm a handover to invoicing', await upd(view, 'handovers', hand, { received_confirmed_at: new Date().toISOString() }));
allowed('invoicing confirms a handover to them', await upd(inv, 'handovers', hand, { received_confirmed_at: new Date().toISOString() }));
// ── Each record keeps its own exchange rate ───────────────────────────────
{
  const usd = Number(fx.value.USD);
  const rate = (table, id) => mgr.from(table).select('currency, fx_rate').eq('id', id).single().then((x) => x.data);
  let q = await ask(off, 100, { currency: 'USD' });
  check('a USD request starts with the rate in settings', q.data?.fx_rate === usd, JSON.stringify(q.error ?? q.data?.fx_rate));
  const older = q.data.id;
  q = await ask(off, 100, { currency: 'USD', fx_rate: 14.25 }); check('a rate typed on the request is kept', q.data?.fx_rate === 14.25);
  q = await ask(off, 100, { currency: 'GHS', fx_rate: 9 }); check('GHS always has rate 1', q.data?.fx_rate === 1);
  denied('a rate below zero is refused', await ask(off, 100, { currency: 'USD', fx_rate: -2 }));
  await mgr.from('settings').update({ value: { ...fx.value, USD: usd + 5 } }).eq('key', 'fx_to_ghs');
  check('a new rate in settings leaves old records alone', (await rate('payment_requests', older)).fx_rate === usd);
  q = await ask(off, 100, { currency: 'USD' }); check('and counts for new ones', q.data?.fx_rate === usd + 5);
  await mgr.from('settings').update({ value: fx.value }).eq('key', 'fx_to_ghs');
  // Desk lead may approve up to GHS 5,000.
  q = await ask(off, 500, { currency: 'USD', fx_rate: 1 }); denied('a low typed rate does not get past the limit', await upd(lead, 'payment_requests', q.data.id, { status: 'Approved' }));
  denied('the rate is frozen once submitted', await upd(off, 'payment_requests', q.data.id, { fx_rate: 2 }));
  denied('not even by a manager', await upd(mgr, 'payment_requests', q.data.id, { fx_rate: 2 }));
  q = await ask(off, 300, { currency: 'USD', fx_rate: 20 }); denied('a higher rate on the request counts for the limit', await upd(lead, 'payment_requests', q.data.id, { status: 'Approved' }));
  q = await ask(off, 300, { currency: 'USD' }); allowed('USD 300 at the settings rate is within the limit', await upd(lead, 'payment_requests', q.data.id, { status: 'Approved' }));

  let c = await off.from('cost_lines').insert({ shipment_id: ship.id, category: 'Shipping line', estimated_amount: 100, currency: 'USD' }).select().single();
  check('a cost line can be in USD', c.data?.fx_rate === usd, c.error?.message);
  c = await off.from('cost_lines').update({ currency: 'GHS' }).eq('id', c.data.id).select().single(); check('back to GHS: rate 1', c.data?.fx_rate === 1);
  c = await off.from('cost_lines').update({ currency: 'USD', fx_rate: 15.1 }).eq('id', c.data.id).select().single(); check('USD with a typed rate', c.data?.fx_rate === 15.1);
  c = await off.from('cost_lines').update({ currency: 'EUR' }).eq('id', c.data.id).select().single(); check('another currency takes its own rate', c.data?.fx_rate === Number(fx.value.EUR));
  denied('an unknown currency needs a typed rate', await off.from('cost_lines').update({ currency: 'XXX' }).eq('id', c.data.id).select());
  const bill = await fin.from('invoices').insert({ shipment_id: ship.id, invoice_no: `FX-${Date.now()}`, amount: 10, currency: 'USD', fx_rate: 16 }).select().single();
  check('an invoice keeps its rate', bill.data?.fx_rate === 16, bill.error?.message);
  const { data: facts } = await mgr.from('shipment_facts').select('fx_rate').eq('id', ship.id).single(); check('the file has a rate', facts.fx_rate > 0);
  denied('documentation cannot change the rate of a file', await upd(doc, 'shipments', ship.id, { fx_rate: 99 }));
  denied('a viewer cannot change a rate', await upd(view, 'cost_lines', c.data.id, { fx_rate: 99 }));
}
// ── The phone screen of a Field Clerk ─────────────────────────────────────
{
  const id = (await open(off, crew)).data.id;
  const truck = async (x) => (await mgr.from('transport_jobs').insert({ shipment_id: id, transporter: 'List test', rate: 4321, ...x }).select().single()).data.id;
  const [on, back, nopod, gone] = await Promise.all([truck({ status: 'Dispatched' }), truck({ status: 'Planned' }), truck({ status: 'Delivered', delivered_at: '2026-12-20T10:00:00Z' }), truck({ status: 'Cancelled' })]);
  const list = (await clerk.rpc('field_trucks')).data ?? [], has = (x) => list.some((j) => j.id === x);
  check('the clerk sees every truck that needs something', has(on) && has(back) && has(nopod));
  check('and not a cancelled one', !has(gone));
  check('without the rates', list.length > 0 && list.every((j) => j.rate === null) && !/4321/.test(JSON.stringify(list.map((j) => j.rate))));
  for (const [n, c] of [['viewer', view], ['officer', off], ['nobody signed in', stranger]]) check(`${n} gets nothing from the clerk list`, !((await c.rpc('field_trucks')).data?.length));
  const late = (await addPaper(clerk, { doc_type: 'POD', shipment_id: id, uploaded_by: nid('field.clerk'), file_path: `intake/${crypto.randomUUID()}-pod.jpg`, file_name: 'pod.jpg' })).data.id;
  check('a photo added later is accepted', !(await clerk.rpc('field_truck_step', { p_id: nopod, p_status: 'Delivered', p_pod_doc_id: late })).error);
  const { data: j } = await mgr.from('transport_jobs').select('delivered_at, pod_doc_id, rate').eq('id', nopod).single();
  check('and keeps the time of the delivery and the rate', j.delivered_at.startsWith('2026-12-20T10:00') && j.pod_doc_id === late && j.rate === 4321, JSON.stringify(j));
  check('a delivered truck does not go back on the road', !!(await clerk.rpc('field_truck_step', { p_id: nopod, p_status: 'Dispatched' })).error);
  check('the finished truck leaves the list', !((await clerk.rpc('field_trucks')).data ?? []).some((x) => x.id === nopod));
}
// ── Discounts, write-offs and extra credit above a limit ──────────────────
{
  const tag = Date.now(), days = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  const card = { currency: 'GHS', revenue: { perShipment: 1000 } };
  const cust = async (c, extra = {}) => c.from('customers').insert({ name: `Limit test ${crypto.randomUUID().slice(0, 8)}`, ...extra }).select().single();
  const id = (await cust(fin, { rate_card: card })).data.id;
  const file = async (c = mgr, extra = {}) => (await open(c, { ...crew, customer_id: id, container_spec: '1x20GP', ...extra })).data;
  const see = async (t, x) => (await mgr.from(t).select('*').eq('id', x).single()).data;
  const asked = async (col, x, status = 'Waiting') => (await mgr.from('limit_requests').select('*').eq(col, x).eq('status', status).order('created_at')).data;
  const yes = (c, q) => c.rpc('decide_limit', { p_id: q.id, p_approve: true }), no = (c, q, why) => c.rpc('decide_limit', { p_id: q.id, p_approve: false, p_reason: why });

  // Quotes: desk lead 5 %, operations manager 10 %, managing director no limit.
  let s = await file();
  check('the price list fills the quote', s && (await see('shipments', s.id)).quoted_amount === 1000);
  await upd(lead, 'shipments', s.id, { quoted_amount: 950 });
  check('5 % off is inside the limit of a desk lead', (await see('shipments', s.id)).quoted_amount === 950 && !(await asked('shipment_id', s.id)).length);
  allowed('6 % off is saved as a request', await upd(lead, 'shipments', s.id, { quoted_amount: 940, status_note: 'x' }));
  let [q] = await asked('shipment_id', s.id);
  check('the old quote stays while it waits', (await see('shipments', s.id)).quoted_amount === 950 && q?.kind === 'Quote' && q.measure === 6 && q.new_value.quoted_amount === 940 && q.requested_by === pid('import.lead'), JSON.stringify(q));
  check('nobody approves their own request', !!(await yes(lead, q)).error);
  for (const [n, c] of [['officer', off], ['viewer', view], ['documentation', doc], ['invoicing', inv], ['field clerk', clerk], ['stranger', stranger], ['anonymous', nobody]]) {
    check(`${n} cannot approve a discount`, !!(await yes(c, q)).error); check(`${n} cannot reject a discount`, !!(await no(c, q, 'x')).error);
  }
  check('finance has no limit for discounts', !!(await yes(fin, q)).error);
  for (const [n, c] of [['field clerk', clerk], ['stranger', stranger], ['anonymous', nobody]]) denied(`${n} sees no requests`, await c.from('limit_requests').select('*'));
  for (const [n, c] of [['lead', lead], ['manager', mgr], ['managing director', md]]) {
    denied(`${n} cannot write a request by hand`, await c.from('limit_requests').update({ status: 'Approved', measure: 0 }).eq('id', q.id).select());
    denied(`${n} cannot add a request by hand`, await c.from('limit_requests').insert({ kind: 'Quote', measure: 1, shipment_id: s.id }).select());
  }
  denied('nobody deletes a request', await md.from('limit_requests').delete().eq('id', q.id).select());
  check('a rejection needs a reason', !!(await no(mgr, q, ' ')).error);
  check('the operations manager approves 6 %', !(await yes(mgr, q)).error);
  let now = await see('shipments', s.id);
  check('then the new quote counts', now.quoted_amount === 940 && now.quote_by === pid('ops.manager') && now.price_manual, JSON.stringify([now.quoted_amount, now.quote_by]));
  check('a request is answered once', !!(await yes(md, q)).error);
  check('the answer is in the audit log', (await mgr.from('audit_log').select('id').eq('table_name', 'limit_requests').eq('record_id', q.id)).data.length >= 2);
  await upd(lead, 'shipments', s.id, { quoted_amount: 945 });
  check('raising an agreed quote needs nobody', (await see('shipments', s.id)).quoted_amount === 945 && !(await asked('shipment_id', s.id)).length);
  await upd(lead, 'shipments', s.id, { quoted_amount: 930 });
  await upd(lead, 'shipments', s.id, { quoted_amount: 920 });
  let qs = await asked('shipment_id', s.id);
  check('a newer request replaces the one that waited', qs.length === 1 && qs[0].new_value.quoted_amount === 920, JSON.stringify(qs.map((x) => x.new_value)));
  check('the desk lead rejects nothing of their own but takes it back', (await no(lead, qs[0])).data === 'Withdrawn' && (await see('shipments', s.id)).quoted_amount === 945);
  await upd(mgr, 'shipments', s.id, { quoted_amount: 700 });
  [q] = await asked('shipment_id', s.id);
  check('the operations manager has a limit too', q?.measure === 30 && (await see('shipments', s.id)).quoted_amount === 945);
  check('30 % is above every limit but the managing director', !!(await yes(lead, q)).error);
  check('rejecting keeps the old quote', (await no(md, q, 'Too low')).data === 'Rejected' && (await see('shipments', s.id)).quoted_amount === 945 && (await asked('shipment_id', s.id, 'Rejected'))[0].reason === 'Too low');
  await upd(md, 'shipments', s.id, { quoted_amount: 700 });
  check('the managing director needs nobody', (await see('shipments', s.id)).quoted_amount === 700);

  // Ways around it.
  s = await file(lead, { quoted_amount: 500, quote_by: pid('managing.director'), price_manual: true });
  check('a new file cannot start with a discount', (await see('shipments', s.id)).quoted_amount === 1000 && (await asked('shipment_id', s.id)).length === 1);
  await upd(lead, 'shipments', s.id, { quoted_amount: 50, currency: 'USD', fx_rate: 500 });
  check('a made up exchange rate does not hide a discount', (await see('shipments', s.id)).currency === 'GHS' && (await asked('shipment_id', s.id)).length === 1);
  await upd(lead, 'shipments', s.id, { quote_by: pid('managing.director') });
  check('nobody can say that somebody else agreed', (await see('shipments', s.id)).quote_by !== pid('managing.director'));
  const cheap = (await cust(mgr)).data.id;
  s = await file(lead, { customer_id: cheap, quoted_amount: 10 });
  check('no price list: the quote is not stopped', (await see('shipments', s.id)).quoted_amount === 10);
  await upd(lead, 'shipments', s.id, { customer_id: id });
  now = await see('shipments', s.id);
  check('moving it to a customer with a price list checks it', now.quoted_amount === 1000 && (await asked('shipment_id', s.id))[0]?.new_value.quoted_amount === 10, JSON.stringify(now.quoted_amount));
  const box = (await cust(fin, { rate_card: { currency: 'GHS', revenue: { per20: 100 } } })).data.id;
  s = await file(lead, { customer_id: box, container_spec: null });
  const crate = (n) => mgr.from('containers').insert({ shipment_id: s.id, container_no: `LIMU${String(tag + n).slice(-7)}`, size_type: '20GP' }).select();
  await crate(1); await upd(lead, 'shipments', s.id, { quoted_amount: 98 });
  check('one container, 2 % off', (await see('shipments', s.id)).quoted_amount === 98 && !(await asked('shipment_id', s.id)).length);
  allowed('a second container is added', await crate(2));
  check('more containers for the same price is a discount', (await see('shipments', s.id)).quoted_amount === 200 && (await asked('shipment_id', s.id))[0]?.measure === 51, JSON.stringify([(await see('shipments', s.id)).quoted_amount, await asked('shipment_id', s.id)]));

  // Invoices.
  s = await file();
  const bill = (c, x) => c.from('invoices').insert({ shipment_id: s.id, invoice_no: `LIM-${crypto.randomUUID().slice(0, 8)}`, amount: 1000, status: 'Issued', ...x }).select().single();
  check('an invoice at the quote is issued by invoicing', (await bill(inv, {})).data?.status === 'Issued');
  s = await file();
  let i = (await bill(inv, { amount: 900 })).data; [q] = await asked('invoice_id', i.id);
  check('a lower one stays a draft and waits', i.status === 'Draft' && q?.kind === 'Invoice' && q.measure === 10, JSON.stringify([i, q]));
  check('a desk lead cannot approve 10 %', !!(await yes(lead, q)).error);
  check('the manager approves and it is issued', !(await yes(mgr, q)).error && (await see('invoices', i.id)).status === 'Issued');
  await upd(inv, 'invoices', i.id, { amount: 1 });
  check('an issued invoice cannot be made smaller', (await see('invoices', i.id)).amount === 900 && (await asked('invoice_id', i.id)).length === 1);
  s = await file();
  i = (await bill(inv, { amount: 960 })).data; [q] = await asked('invoice_id', i.id);
  check('a desk lead approves 4 % and it is issued', !(await yes(lead, q)).error && (await see('invoices', i.id)).status === 'Issued');
  s = await file();
  i = (await bill(inv, { amount: 950, due_date: days(20) })).data; qs = await asked('invoice_id', i.id);
  check('low and late ask twice', i.status === 'Draft' && qs.length === 2, JSON.stringify(qs));
  await yes(mgr, qs.find((x) => x.kind === 'Invoice'));
  check('one answer is not enough', (await see('invoices', i.id)).status === 'Draft');
  const late = qs.find((x) => x.kind === 'Due date');
  check('20 days is above the limit of finance', late.measure === 20 && !!(await yes(fin, late)).error);
  await yes(mgr, late);
  check('both answers issue it', (await see('invoices', i.id)).status === 'Issued');
  await upd(fin, 'invoices', i.id, { due_date: days(90), invoice_date: days(80) });
  check('a new date does not give more credit', (await see('invoices', i.id)).due_date === days(20) && (await asked('invoice_id', i.id)).length === 1);
  s = await file();
  i = (await bill(inv, { amount: 800 })).data;
  await upd(inv, 'invoices', i.id, { amount: 1000 });
  check('changing the draft takes the request back', !(await asked('invoice_id', i.id)).length);
  await upd(inv, 'invoices', i.id, { status: 'Issued' });
  check('and the right amount is issued', (await see('invoices', i.id)).status === 'Issued');
  check('money received still works', !(await upd(fin, 'invoices', i.id, { amount_paid: 1000 })).error && (await see('invoices', i.id)).status === 'Paid');

  // Costs that the customer does not pay: finance 1,000, operations manager 5,000.
  s = await file();
  const cost = async (c, x) => (await c.from('cost_lines').insert({ shipment_id: s.id, category: 'Other', billable_to_customer: false, ...x }).select().single()).data;
  check('finance writes off 600', (await cost(fin, { actual_amount: 600 }))?.billable_to_customer === false);
  let l = await cost(fin, { actual_amount: 600 }); [q] = await asked('cost_line_id', l.id);
  check('a second 600 is above 1,000 for the file', l.billable_to_customer && q?.measure === 1200, JSON.stringify([l, q]));
  await upd(fin, 'cost_lines', l.id, { actual_amount: 9000 });
  check('the amount is worked out again at the answer', !!(await yes(mgr, q)).error && (await see('cost_lines', l.id)).billable_to_customer);
  await upd(fin, 'cost_lines', l.id, { actual_amount: 700 });
  check('the manager approves 1,300', !(await yes(mgr, q)).error && !(await see('cost_lines', l.id)).billable_to_customer && (await asked('cost_line_id', l.id, 'Approved'))[0]?.measure === 1300);
  await upd(fin, 'cost_lines', l.id, { actual_amount: 4000 });
  check('making an approved write-off larger asks again', (await see('cost_lines', l.id)).billable_to_customer && (await asked('cost_line_id', l.id)).length === 1);
  s = await file();
  l = await cost(inv, { estimated_amount: 5 });
  check('invoicing always asks', l?.billable_to_customer && (await asked('cost_line_id', l.id)).length === 1);
  l = await cost(fin, { actual_amount: 100, currency: 'USD', fx_rate: 1 });
  check('a made up rate does not hide a write-off', l?.billable_to_customer === true);
  await upd(mgr, 'shipments', s.id, { archived: true });
  check('an archived file has nothing waiting', !(await asked('shipment_id', s.id)).length);

  // Credit days: finance 15, operations manager 30.
  const c1 = (await cust(off, { credit_terms_days: 30 })).data; [q] = await asked('customer_id', c1.id);
  check('a new customer starts at 0 days', c1.credit_terms_days === 0 && q?.kind === 'Credit terms' && q.measure === 30, JSON.stringify([c1, q]));
  check('30 days is above finance, not above the manager', !!(await yes(fin, q)).error && !(await yes(mgr, q)).error && (await see('customers', c1.id)).credit_terms_days === 30);
  await upd(fin, 'customers', c1.id, { credit_terms_days: 45 });
  check('finance adds 15 days', (await see('customers', c1.id)).credit_terms_days === 45);
  await upd(fin, 'customers', c1.id, { credit_terms_days: 46, credit_agreed_days: 45 });
  check('but not one more after that', (await see('customers', c1.id)).credit_terms_days === 45 && (await asked('customer_id', c1.id))[0]?.measure === 16);
  await upd(off, 'customers', c1.id, { credit_terms_days: 10 });
  check('anyone may shorten the credit', (await see('customers', c1.id)).credit_terms_days === 10 && !(await asked('customer_id', c1.id)).length);

  // The saved limit is the one that counts.
  const { data: lim } = await md.from('settings').select('value').eq('key', 'authority.quote_discount').single();
  await md.from('settings').update({ value: { ...lim.value, limits: { ...lim.value.limits, 'Desk Lead': 20 } } }).eq('key', 'authority.quote_discount');
  s = await file(lead, { quoted_amount: 800 });
  check('a new number in Settings works at once', (await see('shipments', s.id)).quoted_amount === 800);
  await md.from('settings').update({ value: lim.value }).eq('key', 'authority.quote_discount');
}

// ── Waybill (CMR) ─────────────────────────────────────────────────────────
{
  const { data: cu } = await mgr.from('customers').select('id').limit(1).single();
  const { data: s } = await off.from('shipments').insert({ customer_id: cu.id, service_type: 'Import', file_ref: '', ...crew, bl_or_awb_no: 'WAYBL1', cargo_description: 'Rice' }).select().single();
  const { data: other } = await off.from('shipments').insert({ customer_id: cu.id, service_type: 'Import', file_ref: '', ...crew }).select().single();
  const of = async (job) => (await mgr.from('waybills').select('*').eq('transport_job_id', job).order('created_at')).data;
  const truck = async (v) => (await off.from('transport_jobs').insert({ shipment_id: s.id, transporter: 'Way Haulage', truck_no: 'WB 1-20', driver_name: 'Kofi', ...v }).select().single()).data;
  const j = await truck({}); let [w] = await of(j.id);
  check('a booked truck has one waybill, filled in', w?.bl_no === 'WAYBL1' && w.driver_name === 'Kofi' && w.status === 'Draft' && w.items[0]?.goods === 'Rice', JSON.stringify(w));
  check('a second one for the same truck is refused', !!(await off.from('waybills').insert({ shipment_id: s.id, transport_job_id: j.id, waybill_no: 'x' }).select()).error);
  check('the truck must be on the file', !!(await off.from('waybills').insert({ shipment_id: other.id, transport_job_id: j.id, waybill_no: 'x' }).select()).error);
  const own = (await off.from('waybills').insert({ shipment_id: s.id, waybill_no: 'MY-OWN', status: 'Signed' }).select().single()).data;
  check('number and status are not chosen by hand', own?.waybill_no !== 'MY-OWN' && own?.status === 'Draft', JSON.stringify(own));
  allowed('officer fills it in', await upd(off, 'waybills', w.id, { terminal: 'MPS' }));
  allowed('documentation fills it in', await upd(doc, 'waybills', w.id, { client_ref: 'PO-1' }));
  allowed('field clerk reads it', await clerk.from('waybills').select('id').eq('id', w.id));
  check('it holds no prices', !Object.keys(w).some((k) => /rate|price|amount|cost/.test(k)));
  allowed('viewer reads it', await view.from('waybills').select('id').eq('id', w.id));
  denied('viewer cannot change it', await upd(view, 'waybills', w.id, { terminal: 'X' }));
  denied('invoicing cannot change it', await upd(inv, 'waybills', w.id, { terminal: 'X' }));
  denied('stranger sees no waybills', await stranger.from('waybills').select('id'));
  denied('anonymous sees no waybills', await nobody.from('waybills').select('id'));
  denied('nobody deletes a waybill', await mgr.from('waybills').delete().eq('id', w.id).select());
  for (const [n, c] of [['viewer', view], ['invoicing', inv], ['stranger', stranger], ['anonymous', nobody]]) check(`${n} cannot fill a waybill again`, !!(await c.rpc('refill_waybill', { p_id: w.id })).error);
  check('signed needs a signed copy', !!(await upd(off, 'waybills', w.id, { status: 'Signed' })).error);
  const paper = async (sid) => (await off.from('documents').insert({ shipment_id: sid, doc_type: 'POD', file_path: 'x/way.jpg', file_name: 'way.jpg', status: 'Received' }).select().single()).data;
  check('a paper of another file is not a signed copy', !!(await upd(off, 'waybills', w.id, { status: 'Signed', signed_doc_id: (await paper(other.id)).id })).error);
  await upd(off, 'transport_jobs', j.id, { truck_no: 'WB 2-20' }); [w] = await of(j.id);
  check('the waybill follows its truck', w.truck_no === 'WB 2-20' && w.terminal === 'MPS');
  await upd(off, 'waybills', w.id, { status: 'Printed' }); const no = w.waybill_no;
  await upd(off, 'waybills', w.id, { delivery_date: '2026-01-02', waybill_no: 'OTHER' }); [w] = await of(j.id);
  check('a printed number does not change', w.waybill_no === no && w.delivery_date === '2026-01-02');
  await upd(off, 'transport_jobs', j.id, { status: 'Delivered', delivered_at: new Date().toISOString() });
  check('delivered without a photo is not signed', (await of(j.id))[0].status === 'Printed');
  await upd(off, 'transport_jobs', j.id, { pod_doc_id: (await paper(s.id)).id }); [w] = await of(j.id);
  check('the delivery photo completes the waybill', w.status === 'Signed' && !!w.signed_doc_id);
  denied('a signed waybill is locked', await upd(off, 'waybills', w.id, { truck_no: 'X' }));
  await upd(off, 'waybills', w.id, { status: 'Draft' });
  check('and cannot be opened again', (await of(j.id))[0].status === 'Signed' && (await of(j.id))[0].truck_no === w.truck_no);
  allowed('a manager can correct it', await upd(mgr, 'waybills', w.id, { remarks: 'Corrected' }));
  const j2 = await truck({ truck_no: 'wb 2-20', driver_name: null }); [w] = await of(j2.id);
  check('a known truck brings its driver', w.driver_name === 'Kofi', w.driver_name);
  await upd(off, 'transport_jobs', j2.id, { status: 'Cancelled' });
  check('a cancelled truck cancels its waybill', (await of(j2.id))[0].status === 'Cancelled');
  const many = await Promise.all(Array.from({ length: 6 }, () => off.from('waybills').insert({ shipment_id: other.id, waybill_no: '' }).select('waybill_no').single()));
  check('six at the same moment get six numbers', new Set(many.map((m) => m.data?.waybill_no)).size === 6 && many.every((m) => !m.error), JSON.stringify(many.map((m) => m.error?.message)));
  denied('officer cannot change the company numbers', await off.from('settings').update({ value: {} }).eq('key', 'waybill').select());
}

// ── Drop a folder is for everybody who works in the app ───────────────────
{
  const paper = (n = crypto.randomUUID()) => ({ doc_type: 'Bill of Lading', file_path: `intake/${crypto.randomUUID()}-bl.pdf`, file_name: 'bl.pdf', file_size: 10, sha256: n, extracted: {} });
  const drop = (c, p) => c.rpc('intake_save', { p: { service_type: 'Import', containers: [], documents: [paper()], ...p } });
  const types = await mgr.from('documents').select('doc_type').limit(1); const kind = (await mgr.from('documents').select('doc_type').ilike('doc_type::text', '%B%L%').limit(1)).data?.[0]?.doc_type ?? types.data[0].doc_type;
  const doc1 = () => ({ ...paper(), doc_type: kind });
  const see = async (id) => (await mgr.from('shipments').select('*').eq('id', id).single()).data;
  const base = (await off.from('shipments').insert({ customer_id: ship.customer_id, service_type: 'Import', file_ref: '', ...crew, vessel_or_flight: 'OLD SHIP' }).select().single()).data;
  for (const [n, c] of Object.entries({ officer: off, ...team })) {
    const bl = `DROP${Date.now()}${n.length}`;
    let x = await drop(c, { customer_id: ship.customer_id, file: { ...crew, bl_or_awb_no: bl, vessel_or_flight: 'NEW SHIP', packages: 5, duty_paid_on: '2026-12-01' }, documents: [doc1()], containers: [{ container_no: 'MSKU1234565', size_type: '40HC', seal_no: 'S1' }],
      payment: { payee: 'Customs', payee_type: 'Customs', amount: 10, currency: 'GHS', document: 0 } });
    const f = x.data && await see(x.data.id);
    check(`${n} drops a folder for a new file`, f?.bl_or_awb_no === bl && f.vessel_or_flight === 'NEW SHIP' && f.packages === 5 && f.duty_paid_on === '2026-12-01' && x.data.documents === 1 && x.data.containers === 1, x.error?.message);
    check(`${n}: the payment draft follows the role`, !!x.data?.payment === [off, stl].includes(c), JSON.stringify(x.data));
    x = await drop(c, { new_customer: `Dropped ${n} ${Date.now()}`, file: crew, documents: [doc1()] });
    check(`${n} drops a folder for a new customer`, !x.error && !!x.data?.id, x.error?.message);
    x = await drop(c, { shipment_id: base.id, file: { vessel_or_flight: `BY ${n}`, assigned_officer_id: nid('export.officer') }, documents: [doc1()] });
    const g = await see(base.id), part = ![off, stl].includes(c);
    check(`${n} drops papers for a file that is there`, x.data?.documents === 1, x.error?.message);
    if (part) check(`${n} does not replace the officer`, g.assigned_officer_id === crew.assigned_officer_id);
    if (part && c !== doc) check(`${n} does not replace what others wrote`, g.vessel_or_flight === 'OLD SHIP', g.vessel_or_flight);
    await mgr.from('shipments').update({ vessel_or_flight: 'OLD SHIP', assigned_officer_id: crew.assigned_officer_id }).eq('id', base.id);
  }
  for (const [n, c] of [['viewer', view], ['stranger', stranger], ['anonymous', nobody]]) check(`${n} cannot drop a folder`, !!(await drop(c, { customer_id: ship.customer_id, file: crew, documents: [doc1()] })).error);
  for (const [n, c] of [['documentation', doc], ['customer service', cs], ['field clerk', clerk], ['invoicing', inv]]) {
    check(`${n} still cannot open a file by hand`, !!(await c.from('shipments').insert({ customer_id: ship.customer_id, service_type: 'Import', file_ref: '', ...crew }).select()).error);
    check(`${n} needs at least one paper`, !!(await drop(c, { shipment_id: base.id, file: { voyage: 'X1' }, documents: [] })).error);
  }
  refused('after a drop the role rules still count', await upd(cs, 'shipments', base.id, { vessel_or_flight: 'X' }), /cannot change this/);
}
// ── Every new file has a Shipment ID ──────────────────────────────────────
{
  const without = (x = {}) => ({ assigned_officer_id: crew.assigned_officer_id, desk_lead_id: crew.desk_lead_id, ...x });
  const drop = (c, file, extra = {}) => c.rpc('intake_save', { p: { customer_id: ship.customer_id, service_type: 'Import', file, containers: [], documents: [{ doc_type: 'Other', file_path: `intake/${crypto.randomUUID()}-a.pdf`, file_name: 'a.pdf', file_size: 1, sha256: crypto.randomUUID(), extracted: {} }], ...extra } });
  for (const [n, c] of Object.entries({ officer: off, manager: mgr, 'managing director': md })) refused(`${n} cannot open a file without a Shipment ID`, await open(c, without()), /Type the Shipment ID/);
  refused('spaces are not a Shipment ID', await open(off, without({ register_no: '   ' })), /Type the Shipment ID/);
  refused('nor are other signs', await open(off, without({ register_no: '12,34' })), /only letters, numbers and dashes/);
  for (const [n, c] of Object.entries({ officer: off, ...team })) refused(`${n} cannot drop a new file without one`, await drop(c, without()), /Type the Shipment ID/);
  const no = newId(), a = (await open(off, without({ register_no: ` ${no.toLowerCase()} ` }))).data, b = (await open(off, crew)).data;
  check('it is kept without spaces, in capitals', a?.register_no === no, a?.register_no);
  // Typing an ID must not switch off the checks that the Excel register skips. A manager is the one who could.
  const m = (await open(mgr, { ...crew })).data;
  check('a manager\'s file is a normal new file', !!m?.opened_on && m.next_action_auto && ((await mgr.from('documents').select('id').eq('shipment_id', m.id).eq('status', 'Missing')).data?.length ?? 0) > 0, JSON.stringify(m));
  check('its first step is recorded', !!(await mgr.from('shipment_steps').select('completed_at').eq('shipment_id', m.id).eq('step', 'opened').single()).data?.completed_at);
  refused('a manager needs an officer too', await open(mgr, { register_no: newId() }), /Choose the officer/);
  refused('two files never share one', await open(off, without({ register_no: no })), /shipments_register_no_key/);
  refused('nor after a change', await upd(off, 'shipments', b.id, { register_no: no }), /shipments_register_no_key/);
  refused('it cannot be removed', await upd(mgr, 'shipments', a.id, { register_no: null }), /Every file keeps its Shipment ID/);
  const next = newId(); allowed('it can be changed', await upd(off, 'shipments', a.id, { register_no: next }));
  check('the change is in the history', (await mgr.from('audit_log').select('*').eq('record_id', a.id).order('id', { ascending: false }).limit(5)).data?.some((x) => JSON.stringify(x).includes(next)));
  denied('a viewer cannot change it', await upd(view, 'shipments', a.id, { register_no: newId() }));
  for (const [n, c] of [['customer service', cs], ['invoicing', inv]]) refused(`${n} cannot change it by hand`, await upd(c, 'shipments', a.id, { register_no: newId() }), /cannot change this/);
  // Files from before this rule.
  const old = (await system.from('shipments').insert({ customer_id: ship.customer_id, service_type: 'Import', file_ref: newId(), ...without() }).select().single()).data;
  allowed('a file without one can still be worked on', await upd(off, 'shipments', old.id, { voyage: 'V1' }));
  const late = newId(); let x = await drop(cs, { register_no: late }, { shipment_id: old.id });
  check('a folder may fill the empty box', !x.error && (await mgr.from('shipments').select('register_no').eq('id', old.id).single()).data.register_no === late, x.error?.message);
  await drop(cs, { register_no: newId() }, { shipment_id: old.id });
  check('but does not replace it', (await mgr.from('shipments').select('register_no').eq('id', old.id).single()).data.register_no === late);
  // The waybill follows while it is a draft.
  const w = async () => (await mgr.from('waybills').select('*').eq('shipment_id', a.id).order('created_at')).data;
  await off.from('transport_jobs').insert([{ shipment_id: a.id, transporter: 'A', truck_no: `ID ${Date.now()}` }, { shipment_id: a.id, transporter: 'B', truck_no: `IE ${Date.now()}` }]);
  const [w1] = await w(); await mgr.from('waybills').update({ status: 'Printed' }).eq('id', w1.id);
  const third = newId(); await upd(off, 'shipments', a.id, { register_no: third });
  const after = await w(), p = after.find((y) => y.id === w1.id), d = after.find((y) => y.id !== w1.id);
  check('a draft waybill follows a new Shipment ID', d.job_ref.startsWith(third) && d.waybill_no.includes(third), JSON.stringify([d.job_ref, d.waybill_no, d.status]));
  check('a printed one stays as on paper', p.job_ref === w1.job_ref && p.waybill_no === w1.waybill_no, JSON.stringify([p.job_ref, p.waybill_no]));
}
// ── Permits one by one, delay reasons per part, shipping line and terminal ──
{
  const make = async () => (await off.from('shipments').insert({ customer_id: ship.customer_id, service_type: 'Import', file_ref: '', ...crew }).select().single()).data.id;
  const see = async (id) => (await mgr.from('shipments').select('*').eq('id', id).single()).data;
  const P = (name, submitted_on = null, approved_on = null) => ({ name, submitted_on, approved_on });
  const id = await make();
  refused('the first submitted permit moves the file, so it needs a note', await upd(off, 'shipments', id, { permits: [P('GSA', '2026-12-02')] }), /Say why the status changes/);
  allowed('permits are saved one by one', await upd(off, 'shipments', id, { permits: [P('gsa ', '2026-12-02'), P('IDF', '2026-12-01', '2026-12-04'), P('GSA', '2026-01-01'), P(' ')], status_note: 'Sent' }));
  let f = await see(id);
  check('names, first date and status follow', f.permit_agencies === 'GSA, IDF' && f.permits_applied_on === '2026-12-01' && f.permits_approved_on === null && f.permit_status === 'Partially Approved' && f.status === 'Documentation in Progress' && f.permits.length === 2, JSON.stringify(f.permits));
  await upd(off, 'shipments', id, { permits: [P('GSA', '2026-12-02', '2026-12-06'), P('IDF', '2026-12-01', '2026-12-04')] }); f = await see(id);
  check('all approved: the last approval counts for the file', f.permits_approved_on === '2026-12-06' && f.permit_status === 'Approved');
  await upd(off, 'shipments', id, { permits: [...f.permits, P('FDA')] }); f = await see(id);
  check('one more permit: not all approved any more', f.permits_approved_on === null && f.permit_status === 'Partially Approved' && f.permits_applied_on === '2026-12-01');
  await upd(off, 'shipments', id, { permits_approved_on: '2026-12-09' }); f = await see(id);
  check('a date for all fills only the empty ones', f.permits.map((p) => p.approved_on).join() === '2026-12-06,2026-12-04,2026-12-09' && f.permits_approved_on === '2026-12-09', JSON.stringify(f.permits));
  await upd(off, 'shipments', id, { permit_agencies: 'IDF, EPA' }); f = await see(id);
  check('changed names keep the dates that are known', f.permits.length === 2 && f.permits[0].approved_on === '2026-12-04' && f.permits[1].name === 'EPA' && f.permits[1].approved_on === null, JSON.stringify(f.permits));
  allowed('the file goes back to New', await upd(mgr, 'shipments', id, { status: 'New', status_note: 'Start again' })); f = await see(id);
  check('going back empties the permit dates', f.permits.every((p) => !p.submitted_on && !p.approved_on) && f.permits_applied_on === null, JSON.stringify(f.permits));
  await upd(off, 'shipments', id, { permits: [] }); f = await see(id); check('no permits at all', f.permits === null && f.permit_agencies === null);
  denied('a wrong date is refused', await upd(off, 'shipments', id, { permits: [P('GSA', 'soon')] }));
  denied('a wrong list is refused', await upd(off, 'shipments', id, { permits: { a: 1 } }));

  const old = await make();
  await upd(off, 'shipments', old, { permit_agencies: 'GSA, IDF', permits_applied_on: '2026-12-01', permits_approved_on: '2026-12-02', status_note: 'x' }); f = await see(old);
  check('the way it was still works', f.permits === null && f.permit_agencies === 'GSA, IDF' && f.permit_status === 'Approved');

  const late = { delay_cargo: 'a', delay_permits: 'b', delay_customs: 'c', delay_line: 'd', delay_terminal: 'e', delay_clearance: 'f', delay_money: 'g' };
  for (const [n, c] of [['officer', off], ['documentation', doc], ['customer service', cs], ['invoicing', inv]]) allowed(`${n} may say why a part is late`, await upd(c, 'shipments', id, late));
  denied('viewer cannot', await upd(view, 'shipments', id, late));
  allowed('documentation fills in permits', await upd(doc, 'shipments', id, { permits: [P('LOC', '2026-12-03')], status_note: 'Sent' }));
  refused('customer service cannot fill in permits', await upd(cs, 'shipments', id, { permits: [P('LOC', '2026-12-04')] }), /cannot change this/);
  refused('documentation cannot fill in the terminal payment', await upd(doc, 'shipments', id, { terminal_paid_on: '2026-12-04' }), /cannot change this/);
  allowed('officer fills in DO and terminal dates', await upd(off, 'shipments', old, { do_requested_on: '2026-12-04' }));

  const pay = async (type) => (await off.from('payment_requests').insert({ shipment_id: id, payee: 'Port', payee_type: type, amount: 5, status: 'Draft' }).select().single()).data.id;
  const today = (await see(old)).created_at.slice(0, 10), was = (await see(id)).status;
  const t = await pay('Terminal'), l = await pay('Shipping Line'); f = await see(id);
  check('a draft does not fill the dates', !f.terminal_requested_on && !f.line_requested_on);
  for (const p of [t, l]) await upd(off, 'payment_requests', p, { status: 'Submitted' }); f = await see(id);
  check('asking for the money fills "requested"', f.terminal_requested_on === today && f.line_requested_on === today && !f.terminal_paid_on, JSON.stringify([f.terminal_requested_on, f.line_requested_on]));
  await upd(mgr, 'payment_requests', t, { status: 'Approved' });
  const rcpt = (await off.from('documents').insert({ shipment_id: id, doc_type: 'Receipt', file_path: `${id}/r.pdf`, file_name: 'r.pdf', status: 'Received' }).select().single()).data?.id;
  allowed('finance pays the terminal', await upd(fin, 'payment_requests', t, { status: 'Paid', receipt_doc_id: rcpt })); f = await see(id);
  check('paying the terminal fills "paid" and does not move the file', f.terminal_paid_on === today && f.status === was, f.status);
  const fact = (await off.from('shipment_facts').select('*').eq('id', id).single()).data;
  check('the lists carry the new boxes', fact.terminal_paid_on === today && fact.delay_line === 'd' && fact.permits.length === 1);
  check('the clerk’s list still hides prices', (await clerk.from('shipment_facts').select('*').eq('id', id).single()).data?.revenue === null);

  // The operation date closes a file for a month.
  const day = (n) => new Date(Date.parse(today) + n * 864e5).toISOString().slice(0, 10), oid = await make();
  refused('a file that is not cleared cannot be closed for a month', await upd(off, 'shipments', oid, { operation_date: today }), /not cleared yet/);
  allowed('cleared and closed in one go', await upd(off, 'shipments', oid, { cleared_on: today, operation_date: day(3), status_note: 'x' }));
  refused('not before it was cleared', await upd(md, 'shipments', oid, { operation_date: day(-1) }), /cannot be before/);
  refused('not far ahead', await upd(md, 'shipments', oid, { operation_date: day(40) }), /one month ahead/);
  allowed('invoicing may fill it in', await upd(inv, 'shipments', oid, { operation_date: day(1) }));
  refused('documentation may not', await upd(doc, 'shipments', oid, { operation_date: day(2) }), /cannot change this/);
  denied('viewer may not', await upd(view, 'shipments', oid, { operation_date: day(2) }));
  check('the lists carry it', (await off.from('shipment_facts').select('operation_date').eq('id', oid).single()).data.operation_date === day(1));
  await upd(off, 'shipments', oid, { cleared_on: null, status: 'Released', status_note: 'Opened again' });
  check('a file that is opened again has no operation date', (await see(oid)).operation_date === null, JSON.stringify([(await see(oid)).operation_date, (await see(oid)).status]));

  // Only the Managing Director chooses who opens the Monthly dashboard.
  const seen = { value: { people: [pid('ops.manager')] } };
  for (const [n, c] of [['manager', mgr], ['finance', fin], ['officer', off]]) denied(`${n} cannot let themselves in`, await c.from('settings').update(seen).eq('key', 'access.monthly').select());
  denied('manager cannot rename the list', await mgr.from('settings').update({ key: 'x' }).eq('key', 'access.monthly').select());
  denied('manager cannot archive the list', await mgr.from('settings').update({ archived: true }).eq('key', 'access.monthly').select());
  allowed('the MD chooses', await md.from('settings').update({ value: { people: [] } }).eq('key', 'access.monthly').select());
  // Management reports: only the same people, also in the audit log.
  const rep = { period: '2026-12', currency: 'USD', figures: [], report: { headline: 'x' } }, access = (people) => md.from('settings').update({ value: { people } }).eq('key', 'access.monthly').select();
  const made = await md.from('management_reports').insert(rep).select().single(); allowed('the MD saves a report', made);
  const readIt = (c) => c.from('management_reports').select('id').eq('id', made.data.id), logged = (c) => c.from('audit_log').select('id').eq('record_id', made.data.id);
  for (const [n, c] of [['manager', mgr], ['finance', fin], ['officer', off], ['viewer', view], ['clerk', clerk]]) { denied(`${n} cannot read it`, await readIt(c)); denied(`${n} cannot add one`, await c.from('management_reports').insert(rep).select()); denied(`${n} cannot change it`, await upd(c, 'management_reports', made.data.id, { archived: true })); }
  denied('manager cannot read it in the audit log', await logged(mgr)); allowed('the MD can', await logged(md)); allowed('manager still reads the rest of the log', await mgr.from('audit_log').select('id').eq('record_id', oid));
  await access([pid('ops.manager'), pid('viewer'), pid('field.clerk')]);
  allowed('a chosen manager reads it', await readIt(mgr)); allowed('and in the log', await logged(mgr)); allowed('and may change it', await upd(mgr, 'management_reports', made.data.id, { report: { headline: 'y' } }));
  allowed('a chosen viewer reads it', await readIt(view)); denied('but cannot change it', await upd(view, 'management_reports', made.data.id, { archived: true })); denied('a field clerk never', await readIt(clerk));
  await access([]); denied('taken off the list: closed again', await readIt(mgr)); denied('nobody deletes a report', await md.from('management_reports').delete().eq('id', made.data.id).select());
  // Customer receipts (SOA): the Managing Director only.
  {
    const rid = await make(); await upd(md, 'shipments', rid, { currency: 'USD', fx_rate: 10, quoted_amount: 500 });
    const pays = (c, x = {}) => c.from('customer_receipts').insert({ shipment_id: rid, amount: 200, ...x }).select();
    denied('no payment on a file that is not invoiced', await pays(md));
    allowed('the test file is invoiced', await upd(md, 'shipments', rid, { status: 'Invoiced', status_note: 'Invoiced on paper' }));
    for (const [n, c] of [['manager', mgr], ['finance', fin], ['officer', off], ['viewer', view], ['clerk', clerk]]) denied(`${n} cannot record a customer payment here`, await pays(c));
    const r = await pays(md, { currency: 'GHS', fx_rate: 3 }); allowed('the MD records a payment', r); check('it takes the currency and rate of the file', r.data?.[0].currency.trim() === 'USD' && r.data[0].fx_rate === 10, JSON.stringify(r.data));
    denied('never more than is owed', await pays(md, { amount: 301 })); denied('not in the future', await pays(md, { received_on: '2999-01-01' })); denied('not below zero', await pays(md, { amount: -5 }));
    const both = await Promise.all([pays(md, { amount: 300 }), pays(md, { amount: 300 })]); check('pressed twice, saved once', both.filter((x) => !x.error).length === 1, JSON.stringify(both.map((x) => x.error?.message)));
    const rec = r.data[0].id, seeR = (c) => c.from('customer_receipts').select('id').eq('id', rec), logR = (c) => c.from('audit_log').select('id').eq('record_id', rec);
    for (const [n, c] of [['manager', mgr], ['finance', fin], ['viewer', view], ['clerk', clerk]]) { denied(`${n} cannot read customer payments`, await seeR(c)); denied(`${n} cannot take one back`, await c.from('customer_receipts').update({ archived: true }).eq('id', rec).select()); }
    denied('manager cannot read them in the log', await logR(mgr)); allowed('the MD can', await logR(md));
    denied('an amount is not rewritten', await md.from('customer_receipts').update({ amount: 1 }).eq('id', rec).select()); denied('nobody deletes one', await md.from('customer_receipts').delete().eq('id', rec).select());
    allowed('the MD takes one back', await md.from('customer_receipts').update({ archived: true }).eq('id', rec).select()); denied('it does not come back', await md.from('customer_receipts').update({ archived: false }).eq('id', rec).select());
  }
  // Commercial: quotations with our cost, for the MD and the people they choose.
  {
    const today = new Date().toISOString().slice(0, 10), later = new Date(Date.now() + 9 * 864e5).toISOString().slice(0, 10);
    const L = (x = {}) => ({ d: 'Agency fee', qty: 2, price: 100, cost: 300, cc: 'GHS', cr: 1, tx: true, ...x });
    const add = (c, x = {}) => c.from('quotations').insert({ quote_no: 'X', client: 'Test client', currency: 'USD', fx_rate: 12, valid_until: later, lines: [L()], ...x }).select(), seeQ = (c, id) => c.from('quotations').select('id').eq('id', id);
    const open = (ids) => md.from('settings').update({ value: { people: ids } }).eq('key', 'access.commercial').select(), logQ = (c, id) => c.from('audit_log').select('id').eq('record_id', id), call = (c, id, x = {}) => c.from('quotation_followups').insert({ quotation_id: id, how: 'Email', note: 'Called', next_on: later, ...x }).select();
    allowed('commercial starts with the MD only', await open([])); denied('a manager cannot let themselves in', await mgr.from('settings').update({ value: { people: [pid('ops.manager')] } }).eq('key', 'access.commercial').select());
    let r = await add(md, { status: 'Accepted', revision: 9, price_total: 5, cost_total: 1, tax_pct: 15 }); allowed('the MD makes a quotation', r); const a = r.data[0];
    check('number, status and sums come from the database', /^CNX-QT-\d{4}-\d{4}$/.test(a.quote_no) && a.status === 'Draft' && a.revision === 1 && a.price_total === 200 && a.cost_total === 50 && a.tax_total === 30, JSON.stringify(a));
    for (const [n, c] of [['manager', mgr], ['finance', fin], ['officer', off], ['viewer', view], ['clerk', clerk], ['nobody', nobody]]) { denied(`${n} cannot read a quotation`, await seeQ(c, a.id)); denied(`${n} cannot make one`, await add(c)); denied(`${n} cannot change one`, await upd(c, 'quotations', a.id, { client: 'x' })); }
    denied('a manager cannot read it in the audit log', await logQ(mgr, a.id));
    await open([pid('ops.manager'), pid('import.officer'), pid('viewer'), pid('field.clerk')]);
    allowed('a chosen officer reads it', await seeQ(off, a.id)); allowed('and makes one', await add(off)); allowed('a chosen manager reads the log', await logQ(mgr, a.id));
    allowed('a chosen viewer reads it', await seeQ(view, a.id)); denied('but makes none', await add(view)); denied('a field clerk never', await seeQ(clerk, a.id)); denied('finance was not chosen', await seeQ(fin, a.id));
    const two = await Promise.all([add(off), add(mgr), add(md)]); check('three at once get three numbers', new Set(two.map((x) => x.data?.[0].quote_no)).size === 3 && two.every((x) => !x.error), JSON.stringify(two.map((x) => x.error?.message)));
    for (const [n, x] of [['no description', { d: ' ' }], ['a quantity of zero', { qty: 0 }], ['a price below zero', { price: -1 }], ['a strange currency', { cc: 'XXX' }]]) denied(`no line with ${n}`, await add(off, { lines: [L(x)] }));
    denied('a draft is not followed up', await call(off, a.id)); denied('a draft is not accepted', await upd(off, 'quotations', a.id, { status: 'Accepted' })); denied('declined needs a reason', await upd(off, 'quotations', a.id, { status: 'Declined' }));
    const none = (await add(off, { lines: [] })).data[0].id; denied('nothing to send without a price', await upd(off, 'quotations', none, { status: 'Sent' })); denied('not sent in the future', await upd(off, 'quotations', a.id, { status: 'Sent', sent_on: later }));
    r = await upd(off, 'quotations', a.id, { status: 'Sent' }); allowed('sent', r); check('with today and a follow-up after 3 days', r.data?.[0].sent_on === today && Date.parse(r.data[0].follow_up_on) - Date.parse(today) === 3 * 864e5, JSON.stringify(r.data));
    denied('prices of a sent quotation are closed', await upd(md, 'quotations', a.id, { lines: [L({ price: 1 })] })); denied('the client name too', await upd(off, 'quotations', a.id, { client: 'y' })); allowed('the team note is open', await upd(off, 'quotations', a.id, { notes: 'y' }));
    allowed('a follow-up is written down', await call(off, a.id)); check('it moves the next date', (await md.from('quotations').select('follow_up_on').eq('id', a.id).single()).data.follow_up_on === later);
    denied('not by a viewer', await call(view, a.id)); denied('not by finance', await call(fin, a.id)); denied('a follow-up is not rewritten', await md.from('quotation_followups').update({ note: 'z' }).eq('quotation_id', a.id).select()); denied('nor deleted', await md.from('quotation_followups').delete().eq('quotation_id', a.id).select());
    r = await upd(off, 'quotations', a.id, { status: 'Accepted' }); check('accepted today, no more follow-ups', r.data?.[0].decided_on === today && r.data[0].follow_up_on === null, r.error?.message);
    denied('an accepted one is not a draft again', await upd(off, 'quotations', a.id, { status: 'Draft' })); allowed('the answer can be undone', await upd(off, 'quotations', a.id, { status: 'Sent' }));
    r = await upd(off, 'quotations', a.id, { status: 'Draft' }); check('changed after sending: revision 2', r.data?.[0].revision === 2 && r.data[0].sent_on === null, r.error?.message); denied('nobody deletes a quotation', await md.from('quotations').delete().eq('id', a.id).select());
    // Rates of suppliers: who gave them and what they charge.
    const sup = (c, x = {}) => c.from('rate_suppliers').insert({ name: `Agent ${Math.random()}`, country: 'China', ...x }).select(), R = (x = {}) => ({ d: 'Ocean freight', qty: 2, cost: 150.5, ...x });
    r = await sup(off); allowed('an officer adds a supplier', r); const s1 = r.data[0]; denied('the same name twice', await sup(off, { name: ` ${s1.name.toUpperCase()} ` }));
    const rate = (c, x = {}) => c.from('supplier_rates').insert({ quotation_id: a.id, supplier_id: s1.id, ...x }).select();
    r = await rate(off, { lines: [R()], total: 9 }); allowed('asked for a rate', r); const w = r.data[0]; check('nothing received yet', w.status === 'Waiting' && w.total === 0 && w.received_on === null && w.lines.length === 0, JSON.stringify(w));
    r = await upd(off, 'supplier_rates', w.id, { status: 'Received', lines: [R()], total: 9, valid_until: later, incoterm: 'EXW' }); check('the total comes from the database', r.data?.[0].total === 301 && r.data[0].received_on === today, r.error?.message);
    for (const [t, x] of [['without lines', { lines: [] }], ['with a cost below zero', { lines: [R({ cost: -1 })] }], ['without a cost', { lines: [R({ cost: null })] }], ['without a description', { lines: [R({ d: '' })] }], ['from the future', { lines: [R()], received_on: later }], ['before it was asked', { lines: [R()], received_on: '2020-01-01' }], ['with a strange Incoterm', { lines: [R()], incoterm: 'ABC' }]]) denied(`no rate ${t}`, await rate(off, { status: 'Received', ...x }));
    const other = (await add(off)).data[0].id; r = await upd(off, 'supplier_rates', w.id, { quotation_id: other }); check('a rate stays with its quotation', r.data?.[0].quotation_id === a.id, r.error?.message);
    allowed('a chosen viewer reads rates', await view.from('supplier_rates').select('id').eq('id', w.id)); denied('but adds none', await rate(view)); denied('nor a supplier', await sup(view));
    for (const [n2, c] of [['finance', fin], ['clerk', clerk], ['nobody', nobody]]) { denied(`${n2} cannot read a rate`, await c.from('supplier_rates').select('id').eq('id', w.id)); denied(`${n2} cannot read a supplier`, await c.from('rate_suppliers').select('id').eq('id', s1.id)); denied(`${n2} cannot add a rate`, await rate(c)); denied(`${n2} cannot change one`, await upd(c, 'supplier_rates', w.id, { notes: 'x' })); denied(`${n2} cannot change a supplier`, await upd(c, 'rate_suppliers', s1.id, { notes: 'x' })); }
    denied('nobody deletes a rate', await md.from('supplier_rates').delete().eq('id', w.id).select()); denied('nor a supplier', await md.from('rate_suppliers').delete().eq('id', s1.id).select()); allowed('a chosen manager reads rates in the log', await logQ(mgr, w.id));
    allowed('a draft takes an Incoterm', await upd(off, 'quotations', other, { incoterm: 'EXW' })); await upd(off, 'quotations', other, { status: 'Sent' }); denied('a sent one keeps it', await upd(off, 'quotations', other, { incoterm: 'FOB' }));
    await open([]); denied('taken off the list: closed again', await seeQ(off, a.id)); denied('the rates too', await off.from('supplier_rates').select('id').eq('id', w.id)); denied('and in the log', await logQ(mgr, w.id));
  }
  // The Cash flow forecast: its own list of people, rates that a Field Clerk cannot read, and the CIF value of a file.
  for (const [n, c] of [['manager', mgr], ['finance', fin], ['officer', off]]) denied(`${n} cannot open the forecast for themselves`, await c.from('settings').update(seen).eq('key', 'access.forecast').select());
  allowed('the MD chooses who sees the forecast', await md.from('settings').update({ value: { people: [] } }).eq('key', 'access.forecast').select());
  const rates = async (c) => (await c.from('settings').select('value').eq('key', 'forecast.assumptions')).data.length;
  check('a field clerk cannot read the forecast rates', (await rates(clerk)) === 0 && (await clerk.from('settings').select('key')).data.length > 5); check('an officer can', (await rates(off)) === 1);
  for (const [n, c] of [['officer', off], ['finance', fin], ['viewer', view]]) denied(`${n} cannot change the forecast rates`, await c.from('settings').update({ description: 'x' }).eq('key', 'forecast.assumptions').select());
  allowed('documentation fills in the CIF value', await upd(doc, 'shipments', oid, { cif_value: 5000 }));
  denied('customer service may not', await upd(cs, 'shipments', oid, { cif_value: 1 })); denied('and it is never below zero', await upd(off, 'shipments', oid, { cif_value: -1 }));
  { const { data } = await clerk.rpc('field_files', { p_id: oid }); check('a field clerk gets the file without its CIF value', data.length === 1 && data[0].cif_value === null); }

  // The accounts of a file.
  {
    const aid = await make(), add1 = async (c, x) => (await c.from('cost_lines').insert({ shipment_id: aid, category: 'Duty', currency: 'GHS', ...x }).select().single());
    await upd(mgr, 'shipments', aid, { currency: 'USD', fx_rate: 10, quoted_amount: 800, estimated_cost: 90 });
    const refundable = (await add1(doc, { estimated_amount: 5000 })).data; let a = await see(aid);
    check('a refunded cost does not touch the profit', a.margin === 710 && a.actual_cost === null, JSON.stringify([a.margin, a.actual_cost]));
    const own = (await add1(mgr, { category: 'EPA fee', estimated_amount: 300, billable_to_customer: false })).data; a = await see(aid);
    check('our own expected cost is accrued at its rate, the plan stays', a.actual_cost === 30 && a.estimated_cost === 90 && a.margin === 770, JSON.stringify([a.actual_cost, a.estimated_cost, a.margin]));
    await upd(mgr, 'cost_lines', own.id, { actual_amount: 450 }); check('the bill takes the place of the accrual', (await see(aid)).actual_cost === 45);
    await upd(mgr, 'shipments', aid, { fx_rate: 15 }); check('another rate of the file: worked out again', (await see(aid)).actual_cost === 30);
    await upd(mgr, 'shipments', aid, { fx_rate: 10 });
    denied('clerk cannot book a cost', await add1(clerk, { actual_amount: 1 }).then((r) => ({ ...r, data: r.data ? [r.data] : [] })));
    denied('viewer cannot book a cost', await add1(view, { actual_amount: 1 }).then((r) => ({ ...r, data: r.data ? [r.data] : [] })));
    const small = (await add1(doc, { category: 'COC', actual_amount: 100000, billable_to_customer: false })).data;
    check('documentation cannot decide alone that Connex pays', small?.billable_to_customer === true);

    // Paid without a request.
    refused('not booked as paid at once', await add1(fin, { actual_amount: 5, paid_on: today, paid_how: 'x' }), /marks it as paid/);
    refused('documentation cannot mark as paid', await upd(doc, 'cost_lines', small.id, { paid_on: today, paid_how: 'cash' }), /Only finance or a manager/);
    refused('who booked it cannot mark it as paid', await upd(mgr, 'cost_lines', own.id, { paid_on: today, paid_how: 'cash' }), /someone else/);
    refused('it must say how', await upd(fin, 'cost_lines', own.id, { paid_on: today }), /how it was paid/);
    refused('not in the future', await upd(fin, 'cost_lines', own.id, { paid_on: day(2), paid_how: 'cash' }), /still to come/);
    const p1 = await upd(fin, 'cost_lines', own.id, { paid_on: today, paid_how: 'Cash advance', paid_by: pid('viewer'), created_by: pid('viewer') });
    check('finance marks it, under their own name', p1.data?.[0]?.paid_by === pid('finance') && p1.data[0].created_by === pid('ops.manager'), p1.error?.message);
    refused('a paid cost is closed', await upd(mgr, 'cost_lines', own.id, { actual_amount: 1 }), /already paid/);
    refused('and cannot be removed', await upd(mgr, 'cost_lines', own.id, { archived: true }), /already paid/);
    refused('no payment request for it either', await ask2(off, { cost_line_id: own.id }), /already paid/);
    allowed('finance takes it back', await upd(fin, 'cost_lines', own.id, { paid_on: null }));

    // Payment requests and costs.
    function ask2(c, x) { return c.from('payment_requests').insert({ shipment_id: aid, payee: 'Payee', payee_type: 'Other', amount: 100, status: 'Submitted', ...x }).select(); }
    const line = async (id) => (await mgr.from('cost_lines').select('*').eq('id', id).single()).data, lines = async () => (await mgr.from('cost_lines').select('id').eq('shipment_id', aid).eq('archived', false)).data.length;
    let n = await lines();
    const r1 = (await ask2(off, { payee_type: 'Customs', amount: 4800 })).data[0];
    check('a request without a cost finds the expected one', r1.cost_line_id === refundable.id && (await lines()) === n);
    refused('its currency is fixed now', await upd(mgr, 'cost_lines', refundable.id, { currency: 'USD' }), /payment request/);
    refused('and it cannot be removed', await upd(mgr, 'cost_lines', refundable.id, { archived: true }), /Reject the request first/);
    refused('nor marked as paid by hand', await upd(fin, 'cost_lines', refundable.id, { paid_on: today, paid_how: 'x' }), /Record the payment there/);
    await upd(mgr, 'payment_requests', r1.id, { status: 'Approved' }); await upd(fin, 'payment_requests', r1.id, { status: 'Paid', payment_method: 'Bank' });
    check('paid: the cost has its actual amount', (await line(refundable.id)).actual_amount === 4800);
    refused('not below what is paid', await upd(mgr, 'cost_lines', refundable.id, { actual_amount: 100 }), /less than what is already paid/);
    const r2 = (await ask2(off, { payee: 'UCL office', cost_category: 'UCL', amount: 70, currency: 'USD', fx_rate: 12 })).data[0], l2 = await line(r2.cost_line_id);
    check('a request for a new cost books it', l2.category === 'UCL' && l2.actual_amount === 70 && l2.currency === 'USD' && l2.fx_rate === 12 && l2.from_request && l2.billable_to_customer);
    await upd(mgr, 'payment_requests', r2.id, { cost_line_id: own.id }); check('the cost of a request cannot be swapped', (await mgr.from('payment_requests').select('cost_line_id').eq('id', r2.id).single()).data.cost_line_id === l2.id);
    await upd(mgr, 'payment_requests', r2.id, { status: 'Rejected', rejected_reason: 'no' }); check('rejected: the cost goes away', (await line(l2.id)).archived);
    n = await lines(); const r3 = (await ask2(off, { status: 'Draft', cost_category: 'COC' })).data[0];
    check('a draft books nothing', r3.cost_line_id === null && (await lines()) === n);
    await upd(off, 'payment_requests', r3.id, { status: 'Submitted' }); check('sending it does', (await lines()) === n + 1);
    refused('not a cost of another file', await off.from('payment_requests').insert({ shipment_id: ship.id, payee: 'x', payee_type: 'Other', amount: 1, status: 'Submitted', cost_line_id: own.id }).select(), /cost of this file/);
    const r4 = (await ask2(off, { payee_type: 'Shipping Line', cost_line_id: (await add1(off, { category: 'Shipping line', actual_amount: 1000 })).data.id, amount: 400 })).data[0];
    await upd(mgr, 'payment_requests', r4.id, { status: 'Approved' }); await upd(fin, 'payment_requests', r4.id, { status: 'Paid', payment_method: 'Bank' });
    check('a part payment leaves the bill as it is', (await line(r4.cost_line_id)).actual_amount === 1000);

    // Invoices: our fee and refunded charges.
    const bill = (c, x) => c.from('invoices').insert({ shipment_id: aid, invoice_no: newId(), currency: 'USD', fx_rate: 10, status: 'Issued', ...x }).select().single();
    refused('refunds cannot be more than the invoice', await bill(fin, { amount: 10, refund_amount: 11 }), /(refund|parts)_within/);
    let i = await bill(fin, { amount: 480, refund_amount: 480 }); a = await see(aid);
    check('charges alone are no revenue and no discount', i.data?.status === 'Issued' && a.invoiced_amount === null && a.margin === 755, JSON.stringify([i.error?.message, i.data?.status, a.invoiced_amount, a.margin]));
    i = await bill(fin, { amount: 900, refund_amount: 100 }); a = await see(aid); check('only the fee is revenue', a.invoiced_amount === 800, a.invoiced_amount);
    refused('the split of an issued invoice is fixed', await upd(fin, 'invoices', i.data.id, { refund_amount: 0 }), /already issued/);
    await upd(mgr, 'cost_lines', own.id, { archived: true }); a = await see(aid); check('no own cost left: the plan counts again', a.actual_cost === null && a.margin === 710, JSON.stringify([a.actual_cost, a.margin]));
  }

  // Outlay, inlay, VAT and the disbursement fee.
  {
    const cid = (await mgr.from('customers').insert({ name: `Outlay test ${newId()}` }).select('id').single()).data.id, set = (c, v2) => upd(c, 'customers', cid, { disbursement_pct: v2 });
    for (const [n, c] of [['customer service', cs], ['an officer', off], ['a viewer', view]]) denied(`${n} cannot set a disbursement fee`, await set(c, 6));
    refused('not below the range', await set(fin, 4), /from 5 to 7/); refused('nor above it', await set(mgr, 8), /from 5 to 7/); allowed('finance sets it', await set(fin, 5));
    const fid = (await mgr.from('shipments').insert({ customer_id: cid, service_type: 'Import', currency: 'GHS', estimated_cost: 0, ...crew }).select('id').single()).data.id, now = () => see(fid);
    allowed('the fees of a file', await upd(mgr, 'shipments', fid, { fee_lines: [{ n: 'Agency fee', a: 300 }, { n: 'Customs clearance fee', a: 700 }] }));
    let f = await now(); check('their sum is the quote', f.quoted_amount === 1000, f.quoted_amount);
    for (const [n, l] of [['no name', [{ n: '', a: 1 }]], ['below zero', [{ n: 'x', a: -1 }]], ['a text', [{ n: 'x', a: '1' }]], ['none', []], ['no list', { n: 'x' }]]) denied(`not fees with: ${n}`, await upd(mgr, 'shipments', fid, { fee_lines: l }));
    for (const [n, c] of [['documentation', doc], ['customer service', cs], ['a clerk', clerk], ['a viewer', view]]) denied(`${n} cannot change our fees`, await upd(c, 'shipments', fid, { fee_lines: [{ n: 'x', a: 1 }] }));
    const duty = (await doc.from('cost_lines').insert({ shipment_id: fid, category: 'Duty', currency: 'GHS', estimated_amount: 9000 }).select('id').single()).data;
    f = await now(); check('the disbursement fee follows the outlay, no profit in the outlay itself', f.disbursement_fee === 450 && f.margin === 1450, JSON.stringify([f.disbursement_fee, f.margin]));
    await upd(doc, 'cost_lines', duty.id, { actual_amount: 10000 }); check('the bill takes the place of the accrual', (await now()).disbursement_fee === 500);
    await set(mgr, 6); f = await now(); check('a new agreement counts for open files', f.disbursement_fee === 600 && f.margin === 1600, JSON.stringify([f.disbursement_fee, f.margin]));
    check('the views say the same', (await mgr.from('shipment_facts').select('revenue').eq('id', fid).single()).data.revenue === 1600);
    await upd(mgr, 'shipments', fid, { disbursement_fee: 1 }); check('nobody types it', (await now()).disbursement_fee === 600);
    await upd(mgr, 'shipments', fid, { quoted_amount: 1100 }); f = await now(); check('one amount typed instead: the split goes', f.fee_lines === null && f.quoted_amount === 1100);
    await upd(mgr, 'shipments', fid, { fee_lines: [{ n: 'Agency fee', a: 1000 }] });
    { const { data } = await clerk.rpc('field_files', { p_id: fid }); check('a field clerk sees none of it', data[0].fee_lines === null && data[0].disbursement_fee === null && (await clerk.rpc('field_customers', { p_id: cid })).data[0].disbursement_pct === null); }
    const bill = (x) => fin.from('invoices').insert({ shipment_id: fid, invoice_no: newId(), currency: 'GHS', status: 'Issued', ...x }).select().single();
    denied('wrong VAT is refused', await bill({ amount: 1100, vat_pct: 20, vat_amount: 100 })); denied('VAT on the outlay too', await bill({ amount: 1200, refund_amount: 1000, vat_pct: 20, vat_amount: 200 }));
    let i = await bill({ amount: 10720, refund_amount: 10000, disbursement_fee: 600, vat_pct: 20, vat_amount: 120 }); f = await now();
    check('outlay first: our fee still to come', i.data?.status === 'Issued' && f.invoiced_amount === null && f.margin === 1600, JSON.stringify([i.error?.message, i.data?.status, f.invoiced_amount, f.margin]));
    i = await bill({ amount: 1200, vat_pct: 20, vat_amount: 200 }); f = await now();
    check('all invoiced: revenue without VAT and outlay', i.data?.status === 'Issued' && f.invoiced_amount === 1600 && f.margin === 1600, JSON.stringify([i.error?.message, i.data?.status, f.invoiced_amount, f.margin]));
    refused('the VAT of an issued invoice is fixed', await upd(fin, 'invoices', i.data.id, { vat_pct: 0, vat_amount: 0 }), /already issued/); refused('the disbursement fee too', await upd(fin, 'invoices', i.data.id, { disbursement_fee: 5 }), /already issued/);
    await set(mgr, 7); check('an invoiced file keeps its fee', (await now()).disbursement_fee === 600);
  }
}
console.log(bad ? `${bad} FAILED` : 'all passed'); process.exit(bad ? 1 : 0);
