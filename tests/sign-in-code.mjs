// The sign-in code, checked at the Supabase API itself, bypassing the app.
// Local test stack with sample data only:  TEST_PASSWORD=... npm run test:code
import { createHmac } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
const url = process.env.NEXT_PUBLIC_SUPABASE_URL, anon = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
if (!/127\.0\.0\.1|localhost/.test(url)) { console.error('Refusing to run against a non-local project'); process.exit(1); }
const as = async (name) => { const c = createClient(url, anon, { auth: { persistSession: false } }); const { error } = await c.auth.signInWithPassword({ email: `${name}@example.com`, password: process.env.TEST_PASSWORD }); if (error) throw error; return c; };
export const totp = (key) => {
  const bits = [...key.replace(/=+$/, '')].map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('');
  const t = Buffer.alloc(8); t.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const h = createHmac('sha1', Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)))).update(t).digest(), o = h[19] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
};
let bad = 0;
const check = (name, pass, info = '') => { if (!pass) bad++; console.log(pass ? 'ok  ' : 'FAIL', name, pass ? '' : `[${JSON.stringify(info)}]`); };
const TABLES = ['shipments', 'customers', 'containers', 'documents', 'payment_requests', 'settings', 'work_steps', 'actions', 'quotations', 'customer_receipts', 'audit_log', 'invoices', 'cost_lines'];
const rows = async (c, t) => (await c.from(t).select('*').limit(1)).data?.length ?? 0;
const pid = async (c, name) => (await c.from('profiles').select('id').eq('email', `${name}@example.com`).single()).data.id;
const rule = (c, everyone) => c.from('settings').update({ value: { everyone } }).eq('key', 'access.sign_in_code').select();

const md = await as('managing.director'), mgr = await as('ops.manager'), off = await as('import.officer');
const offId = await pid(md, 'import.officer'), mdId = await pid(md, 'managing.director'), mgrId = await pid(md, 'ops.manager');
await md.rpc('reset_sign_in_code', { p_profile_id: offId });
const o1 = await as('import.officer');
check('without a code, and not required, everything is as before', (await rows(o1, 'shipments')) === 1 && (await o1.rpc('sign_in_step')).data === 'ok');

const { data: f, error: fe } = await o1.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'test' });
if (fe) throw fe;
check('a phone that is not finished changes nothing', (await rows(o1, 'shipments')) === 1);
check('a wrong code is refused', !!(await o1.auth.mfa.challengeAndVerify({ factorId: f.id, code: totp(f.totp.secret) === '000000' ? '111111' : '000000' })).error);
const v = await o1.auth.mfa.challengeAndVerify({ factorId: f.id, code: totp(f.totp.secret) });
check('the right code is accepted', !v.error, v.error?.message);
check('with the code the officer works as before', (await rows(o1, 'shipments')) === 1);

const half = await as('import.officer');
check('password only: the database asks for the code', (await half.rpc('sign_in_step')).data === 'code');
for (const t of TABLES) check(`password only: no ${t}`, (await rows(half, t)) === 0);
check('password only: sees only the own profile', (await half.from('profiles').select('id')).data?.length === 1);
check('password only: cannot change the own profile', !(await half.from('profiles').update({ phone: '000' }).eq('id', offId).select()).data?.length);
check('password only: cannot upload', !!(await half.storage.from('documents').upload(`x/half-${Date.now()}.txt`, new Blob(['x']))).error);
check('password only: sees no stored papers', !(await half.storage.from('documents').list('')).data?.length);
check('password only: cannot save dropped papers', !!(await half.rpc('intake_save', { p: {} })).error);
check('password only: cannot change the password', !!(await half.auth.updateUser({ password: 'Another-pass-1' })).error);
check('password only: cannot remove the phone', !!(await half.auth.mfa.unenroll({ factorId: f.id })).error);
const sneaky = await half.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'other' });
check('password only: cannot connect another phone', !!sneaky.error || !!(await half.auth.mfa.challengeAndVerify({ factorId: sneaky.data.id, code: totp(sneaky.data.totp.secret) })).error);

check('managers see who has a phone', (await md.rpc('sign_in_codes')).data?.includes(offId));
check('staff do not see who has a phone', !(await o1.rpc('sign_in_codes')).data?.length);
check('staff cannot reset a code', !!(await o1.rpc('reset_sign_in_code', { p_profile_id: mgrId })).error);
check('a manager cannot reset the Managing Director', !!(await mgr.rpc('reset_sign_in_code', { p_profile_id: mdId })).error);
check('nobody resets their own code this way', !!(await md.rpc('reset_sign_in_code', { p_profile_id: mdId })).error);
check('a manager cannot switch the rule', !!(await rule(mgr, true)).error);

check('the Managing Director can require codes', (await rule(md, true)).data?.length === 1);
check('people without a phone must connect one', (await mgr.rpc('sign_in_step')).data === 'setup');
check('until then they see nothing, also in a session already open', (await rows(mgr, 'shipments')) === 0 && (await rows(mgr, 'customers')) === 0);
check('people with a code go on working', (await rows(o1, 'shipments')) === 1);
// The Managing Director needs one too. Only the test turns the rule off as the system.
const system = createClient(url, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
check('the system turns it off again', (await rule(system, false)).data?.length === 1);

const r = await md.rpc('reset_sign_in_code', { p_profile_id: offId });
check('a manager resets a lost phone', !r.error, r.error?.message);
check('the reset signs them out', !!(await o1.auth.getUser()).error);
check('the reset is in the change log', (await md.from('audit_log').select('new_values').eq('record_id', offId).order('at', { ascending: false }).limit(1)).data?.[0]?.new_values?.sign_in_code === 'reset by a manager');
check('afterwards the password is enough again', (await rows(await as('import.officer'), 'shipments')) === 1);
void off;
console.log(bad ? `${bad} FAILED` : 'All sign-in code checks passed'); process.exit(bad ? 1 : 0);
