// Calls the Supabase API directly, bypassing the app, to check the database's own rules.
// Local test stack with sample data only:  TEST_PASSWORD=... npm run test:security
import { createClient } from '@supabase/supabase-js';
const url = process.env.NEXT_PUBLIC_SUPABASE_URL, anon = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
if (!/127\.0\.0\.1|localhost/.test(url)) { console.error('Refusing to run against a non-local project'); process.exit(1); }
const as = async (email) => { const c = createClient(url, anon, { auth: { persistSession: false } }); if (email) { const { error } = await c.auth.signInWithPassword({ email, password: process.env.TEST_PASSWORD }); if (error) throw error; } return c; };
const [mgr, off, exp, lead, fin, view, nobody] = await Promise.all(['ops.manager', 'import.officer', 'export.officer', 'import.lead', 'finance', 'viewer', null].map((n) => as(n && n + '@example.com')));
let bad = 0;
const check = (name, pass, info = '') => { if (!pass) bad++; console.log(pass ? 'ok  ' : 'FAIL', name, !pass || process.env.VERBOSE ? `[${info}]` : ''); };
const denied = (name, r) => check(name, !!r.error || (Array.isArray(r.data) && r.data.length === 0), r.error?.message ?? (r.data?.length ? JSON.stringify(r.data) : 'no rows'));
const allowed = (name, r) => check(name, !r.error && (!Array.isArray(r.data) || r.data.length > 0), r.error?.message ?? 'no rows');

const { data: ship } = await mgr.from('shipments').select('id, customer_id').eq('service_type', 'Import').limit(1).single();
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
const forged = await off.from('shipments').insert({ customer_id: ship.customer_id, service_type: 'Import', file_ref: 'FAKE-1', created_by: ship.id, created_at: '2020-01-01' }).select().single();
check('forged file number, author and date are ignored', /^CNX-IMP-\d{4}-\d{4}$/.test(forged.data?.file_ref) && forged.data.created_by !== ship.id && forged.data.created_at > '2026', forged.error?.message);
denied('file number cannot be changed', await upd(off, 'shipments', ship.id, { file_ref: 'FAKE-2' }));
denied('bad container number is refused', await off.from('containers').insert({ shipment_id: ship.id, container_no: 'ABC123' }).select());
const { data: log1 } = await mgr.from('audit_log').select('id').limit(1).single();
denied('manager cannot edit the change log', await upd(mgr, 'audit_log', log1.id, { action: 'insert' }));
denied('manager cannot delete from the change log', await mgr.from('audit_log').delete().eq('id', log1.id).select());
denied('nobody can write the audit log', await mgr.from('audit_log').insert({ table_name: 'x', record_id: ship.id, action: 'insert' }).select());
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
r = await ask(off, 5001); denied('desk lead cannot approve 5,001', await upd(lead, 'payment_requests', r.data.id, { status: 'Approved' }));
r = await ask(off, 400, { currency: 'USD' }); denied('foreign currency counts: USD 400 is over 5,000 GHS', await upd(lead, 'payment_requests', r.data.id, { status: 'Approved' }));
const { data: fx } = await mgr.from('settings').select('value').eq('key', 'fx_to_ghs').single();
await mgr.from('settings').update({ value: { ...fx.value, USD: 0 } }).eq('key', 'fx_to_ghs');
denied('a zero exchange rate does not open the limit', await upd(lead, 'payment_requests', r.data.id, { status: 'Approved' }));
await mgr.from('settings').update({ value: fx.value }).eq('key', 'fx_to_ghs');
r = await ask(off, 60000); denied('operations manager cannot approve 60,000', await upd(mgr, 'payment_requests', r.data.id, { status: 'Approved' }));

r = await off.from('cash_advances').insert({ shipment_id: ship.id, officer_id: meOff.id, amount: 1000, purpose: 'Security test' }).select().single();
const c1 = r.data?.id; allowed('officer requests cash', r);
denied('officer cannot approve own cash', await upd(off, 'cash_advances', c1, { approved_by: meOff.id }));
denied('cash cannot be issued before approval', await upd(fin, 'cash_advances', c1, { status: 'Issued' }));
allowed('desk lead approves cash', await upd(lead, 'cash_advances', c1, { approved_by: meOff.id }));
denied('cash amount is frozen after approval', await upd(off, 'cash_advances', c1, { amount: 9000 }));
denied('officer cannot issue cash to themselves', await upd(off, 'cash_advances', c1, { status: 'Issued' }));
r = await upd(fin, 'cash_advances', c1, { status: 'Issued' }); allowed('finance issues cash', r);
check('retire by = issued + 48 h', r.data && new Date(r.data[0].retire_due) - new Date(r.data[0].issued_at) === 48 * 3600e3);
allowed('officer retires cash', await upd(off, 'cash_advances', c1, { retired_at: new Date().toISOString(), amount_spent: 900, balance_returned: 100 }));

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
const fold = (p) => off.rpc('intake_save', { p: { customer_id: ship.customer_id, service_type: 'Import', file: {}, containers: [], documents: [], ...p } });
r = await fold({ file: { cargo_description: 'Folder test', status: 'Closed', archived: true, file_ref: 'FAKE-2', quoted_amount: 1 }, payment: { amount: 10, payee: 'x', payee_type: 'Customs', status: 'Paid', approved_by: ship.id } });
const saved = r.data && (await mgr.from('shipments').select('status, archived, file_ref').eq('id', r.data.id).single()).data;
check('a folder cannot set stage, number or archive', r.error ? true : /^CNX-IMP/.test(saved.file_ref) && !saved.archived && saved.status !== 'Closed', JSON.stringify(saved ?? r.error));
r = r.error ? await fold({ payment: { amount: 10, payee: 'x', payee_type: 'Customs', status: 'Paid' } }) : r;
const paid = (await mgr.from('payment_requests').select('status, approved_by').eq('shipment_id', r.data?.id)).data;
check('a folder only makes a draft payment', paid?.length === 1 && paid[0].status === 'Draft' && !paid[0].approved_by, JSON.stringify(paid ?? r.error));
r = await fold({ documents: [{ doc_type: 'Other', file_path: null, file_name: 'ghost.pdf', sha256: 'nothing' }] });
check('a folder cannot file a paper that was not uploaded', !!r.error, JSON.stringify(r.data));
console.log(bad ? `${bad} FAILED` : 'all passed'); process.exit(bad ? 1 : 0);
