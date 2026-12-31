import { test } from 'node:test';
import assert from 'node:assert/strict';
import { patient } from '../src/lib/supabase/patient';

const A = 'https://x.supabase.co/rest/v1/';
/** A server that plays the given answers in order: a status, 'hang' or 'broken'. */
const server = (...plan: (number | 'hang' | 'broken')[]) => {
  let n = 0;
  const f = patient((_u, init) => {
    const p = plan[n++] ?? 200;
    if (p === 'broken') return Promise.reject(new TypeError('fetch failed'));
    if (p === 'hang') return new Promise((_, no) => init!.signal!.addEventListener('abort', () => no(init!.signal!.reason)));
    return Promise.resolve(new Response('[]', { status: p }));
  }, 20, () => 0);
  return { f, sent: () => n };
};

test('a read is asked once more', async () => {
  for (const first of ['hang', 'broken', 503] as const) { const s = server(first, 200); assert.equal((await s.f(`${A}shipments`)).status, 200); assert.equal(s.sent(), 2); }
  const s = server('hang', 200); assert.equal((await s.f(`${A}rpc/field_files`, { method: 'POST', body: '{}' })).status, 200);
});
test('only once more', async () => {
  const s = server('hang', 'hang', 200); await assert.rejects(s.f(`${A}shipments`), { name: 'AbortError' }); assert.equal(s.sent(), 2);
});
test('a save is never sent twice', async () => {
  for (const method of ['POST', 'PATCH', 'PUT', 'DELETE']) for (const first of ['hang', 'broken'] as const) {
    const s = server(first, 200); await assert.rejects(s.f(`${A}shipments`, { method, body: '{}' })); assert.equal(s.sent(), 1);
  }
  for (const fn of ['intake_save', 'advance_shipment', 'field_truck_step']) { const s = server(503, 200); assert.equal((await s.f(`${A}rpc/${fn}`, { method: 'POST' })).status, 503); assert.equal(s.sent(), 1); }
});
test('a real refusal is not repeated, and a page that was left stops', async () => {
  for (const code of [400, 401, 403, 404, 500]) { const s = server(code, 200); assert.equal((await s.f(`${A}shipments`)).status, code); assert.equal(s.sent(), 1); }
  const s = server('hang', 200), left = AbortSignal.timeout(5); await assert.rejects(s.f(`${A}shipments`, { signal: left })); assert.equal(s.sent(), 1);
});
test('sign-in is left alone', async () => {
  const s = server('broken', 200); await assert.rejects(s.f('https://x.supabase.co/auth/v1/user')); assert.equal(s.sent(), 1);
});
