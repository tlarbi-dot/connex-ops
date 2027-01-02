'use server';
import { revalidatePath } from 'next/cache';
import { act, backPath, date, friendly, go, num, oneOf, str } from '@/lib/action';
import { requireMe } from '@/lib/auth';
import { isId, loadSettings } from '@/lib/data';
import { CURRENCIES } from '@/lib/constants';
import { ratesOf } from '@/lib/metrics';
import { canSeeCommercial, canWrite } from '@/lib/roles';
import { db } from '@/lib/supabase/server';
import { HOW, INCOTERMS, KINDS, linesOf, MAX_LINES, priceFor, RATE_STATUS, rateLines, type Line, type RateLine } from '@/lib/quotation/parts';
import type { Json, TablesUpdate } from '@/lib/database.types';

const HOME = '/commercial/quotations';
async function team(fd: FormData) {
  const me = await requireMe(), settings = await loadSettings();
  if (!canSeeCommercial(me.profile, settings)) go(HOME, 'err', 'Only the commercial team can do that.');
  const id = str(fd, 'id') ?? '';
  return { me: me.profile, settings, id: isId(id) ? id : '' };
}
const gone = { message: 'This quotation is not there any more. Load the page again.' };

class Refused extends Error {}
/**
 * A new quotation, or the whole form of a draft. What is refused comes back as a text for the form:
 * going to the page again with a message would empty everything that was typed.
 */
export async function saveQuotation(fd: FormData): Promise<{ error: string }> {
  try { return await save(fd); } catch (e) { if (e instanceof Refused) return { error: e.message }; throw e; }
}
/** The lines as the browser sends them: numbers are still text. */
function typedLines(fd: FormData): Record<string, unknown>[] {
  try { const v: unknown = JSON.parse(str(fd, 'lines') ?? '[]'); if (Array.isArray(v)) return v as Record<string, unknown>[]; } catch { /* said below */ }
  throw new Refused('The lines could not be read. Nothing was saved.');
}
const n = (v: unknown) => { const t = String(v ?? '').replace(/,/g, '').trim(); return t === '' ? null : Number(t); };
const term = (fd: FormData) => oneOf(fd, 'incoterm', INCOTERMS.map((i) => i.value));
const like = (name: string) => name.replace(/[\\%_]/g, '\\$&');

/** Lines that are completely empty are left out. */
async function save(fd: FormData): Promise<never> {
  const { me, settings, id } = await team(fd), currency = oneOf(fd, 'currency', CURRENCIES) ?? 'GHS', rates = ratesOf(settings), fx = currency === 'GHS' ? 1 : num(fd, 'fx_rate') || rates[currency] || 0;
  const bad = (t: string): never => { throw new Refused(t); };
  if (!canWrite(me.role)) bad('Your role can view but not change.');
  if (!(fx > 0)) bad(`Enter the exchange rate for ${currency}.`);
  const raw = typedLines(fd);
  const lines = raw.slice(0, MAX_LINES + 1).flatMap((r): Line[] => {
    const d = String(r.d ?? '').trim().slice(0, 300), price = n(r.price), cost = n(r.cost), qty = n(r.qty) ?? 1, cc = CURRENCIES.find((c) => c === r.cc) ?? currency;
    if (!d && price == null && cost == null) return [];
    if (!d) bad('Every line needs a description.');
    if (![price ?? 0, cost ?? 0, qty].every((v) => Number.isFinite(v) && v >= 0) || qty === 0) bad(`Check the numbers on the line “${d.slice(0, 60)}”.`);
    return [{ d, unit: String(r.unit ?? '').trim().slice(0, 30) || null, qty, price: price ?? 0, cost, cc, cr: cc === currency ? fx : rates[cc] || 1, tx: r.tx !== false, ...(String(r.s ?? '').trim() && { s: String(r.s).trim().slice(0, 200), ...(isId(String(r.r)) && { r: String(r.r) }) }) }];
  });
  if (lines.length > MAX_LINES) bad(`A quotation has up to ${MAX_LINES} lines.`);
  const client = str(fd, 'client') ?? bad('Enter the name of the client.'), requested = date(fd, 'requested_on') ?? bad('Enter the day the client asked.');
  const sb = db();
  // The name of a customer we know links the quotation to that customer.
  const known = await sb.from('customers').select('id, name').eq('archived', false).ilike('name', like(client)).limit(1);
  if (known.error) bad(friendly(known.error));
  const officer = str(fd, 'officer_id'), customer = known.data?.[0];
  const row = { client: customer?.name ?? client, customer_id: customer?.id ?? null, contact: str(fd, 'contact'), email: str(fd, 'email'), phone: str(fd, 'phone'), officer_id: officer && isId(officer) ? officer : me.id,
    requested_on: requested, valid_until: date(fd, 'valid_until'), service: str(fd, 'service'), route_from: str(fd, 'route_from'), route_to: str(fd, 'route_to'), incoterm: term(fd), cargo: str(fd, 'cargo'), volume: str(fd, 'volume'),
    currency, fx_rate: fx, tax_pct: Math.min(100, Math.max(0, num(fd, 'tax_pct') ?? 0)), lines: lines as unknown as NonNullable<Json>, terms: str(fd, 'terms')?.slice(0, 6000) ?? null, notes: str(fd, 'notes')?.slice(0, 6000) ?? null };
  const { data, error } = id ? await sb.from('quotations').update(row).eq('id', id).eq('archived', false).eq('status', 'Draft').select('id, quote_no')
    : await sb.from('quotations').insert({ ...row, quote_no: '' }).select('id, quote_no');
  if (error) bad(friendly(error));
  const saved = data?.[0] ?? bad('This quotation is not a draft any more, so it was not changed. Load the page again.');
  revalidatePath('/', 'layout');
  return go(`${HOME}/${saved.id}`, 'ok', `Quotation ${saved.quote_no} saved.`);
}

const move = async (fd: FormData, msg: string, from: string[], change: TablesUpdate<'quotations'>) => {
  const { id } = await team(fd);
  await act(fd, HOME, msg, async (sb) => {
    const { data, error } = await sb.from('quotations').update(change).eq('id', id).eq('archived', false).in('status', from).select('id');
    return error ?? (data.length ? undefined : gone);
  });
};
export async function markSent(fd: FormData) { await move(fd, 'Marked as sent.', ['Draft'], { status: 'Sent', sent_on: date(fd, 'sent_on'), follow_up_on: date(fd, 'follow_up_on') }); }
export async function markAccepted(fd: FormData) { await move(fd, 'Accepted by the client.', ['Sent'], { status: 'Accepted', decided_on: date(fd, 'decided_on'), decided_note: str(fd, 'decided_note') }); }
export async function markDeclined(fd: FormData) { await move(fd, 'Saved as declined.', ['Draft', 'Sent'], { status: 'Declined', decided_on: date(fd, 'decided_on'), decided_note: str(fd, 'decided_note') }); }
/** The answer was a mistake: back to waiting for an answer. */
export async function undoAnswer(fd: FormData) { await move(fd, 'Back to waiting for an answer.', ['Accepted', 'Declined'], { status: 'Sent' }); }
export async function changeQuotation(fd: FormData) { await move(fd, 'You can change the quotation now. Mark it as sent again when it is ready.', ['Sent', 'Declined'], { status: 'Draft' }); }
/** Out of the lists. Nothing is deleted. */
export async function archiveQuotation(fd: FormData) { fd.set('back', HOME); await move(fd, 'Quotation archived.', ['Draft', 'Declined'], { archived: true }); }

export async function addFollowUp(fd: FormData) {
  const { id } = await team(fd), how = oneOf(fd, 'how', HOW), note = str(fd, 'note'), on = date(fd, 'done_on');
  if (!how || !note || !on) go(backPath(fd, HOME), 'err', 'Fill in when, how, and what the client said.');
  await act(fd, HOME, 'Follow-up saved.', async (sb) => (await sb.from('quotation_followups').insert({ quotation_id: id, done_on: on, how, note: note.slice(0, 2000), next_on: date(fd, 'next_on') })).error);
}

const RATES = '/commercial/rates';
const contact = (fd: FormData) => ({ kind: oneOf(fd, 'kind', KINDS) ?? 'Company', country: str(fd, 'country'), contact: str(fd, 'contact'), email: str(fd, 'email'), phone: str(fd, 'phone') });
/** A supplier that was asked for a rate, or their answer. What is refused comes back as a text, as with a quotation. */
export async function saveRate(fd: FormData): Promise<{ error: string }> {
  try { return await rate(fd); } catch (e) { if (e instanceof Refused) return { error: e.message }; throw e; }
}
async function rate(fd: FormData): Promise<never> {
  const { me, id } = await team(fd), quote = str(fd, 'quotation_id') ?? '', sb = db();
  const bad = (t: string): never => { throw new Refused(t); };
  if (!canWrite(me.role)) bad('Your role can view but not change.');
  if (!isId(quote)) bad('Open the quotation first and add the rate there.');
  const name = str(fd, 'supplier')?.slice(0, 200) ?? bad('Enter who you asked for the rate.'), status = oneOf(fd, 'status', RATE_STATUS) ?? 'Waiting';
  const lines = status !== 'Received' ? [] : typedLines(fd).flatMap((r): RateLine[] => {
    const d = String(r.d ?? '').trim().slice(0, 300), cost = n(r.cost), qty = n(r.qty) ?? 1;
    if (!d && cost == null) return [];
    if (!d) bad('Every line needs a description.');
    if (cost == null) return bad(`Enter what “${d.slice(0, 60)}” costs.`);
    if (![cost, qty].every((v) => Number.isFinite(v) && v >= 0) || qty === 0) bad(`Check the numbers on the line “${d.slice(0, 60)}”.`);
    return [{ d, unit: String(r.unit ?? '').trim().slice(0, 30) || null, qty, cost }];
  });
  if (status === 'Received' && !lines.length) bad('Write down what the supplier charges.');
  if (lines.length > MAX_LINES) bad(`A rate has up to ${MAX_LINES} lines.`);
  const asked = date(fd, 'asked_on') ?? bad('Enter the day you asked.');
  // A name that is not on the list yet becomes a new supplier.
  const known = await sb.from('rate_suppliers').select('id').eq('archived', false).ilike('name', like(name)).limit(1);
  if (known.error) bad(friendly(known.error));
  let supplier = known.data?.[0]?.id;
  if (!supplier) {
    const made = await sb.from('rate_suppliers').insert({ name, ...contact(fd) }).select('id').single();
    if (made.error) bad(friendly(made.error));
    supplier = made.data!.id;
  }
  const row = { supplier_id: supplier, status, asked_on: asked, received_on: status === 'Waiting' ? null : date(fd, 'received_on'), valid_until: date(fd, 'valid_until'), incoterm: term(fd), transit: str(fd, 'transit')?.slice(0, 200) ?? null,
    currency: oneOf(fd, 'currency', CURRENCIES) ?? 'USD', lines: lines as unknown as NonNullable<Json>, notes: str(fd, 'notes')?.slice(0, 6000) ?? null };
  const { data, error } = id ? await sb.from('supplier_rates').update(row).eq('id', id).eq('archived', false).select('id') : await sb.from('supplier_rates').insert({ ...row, quotation_id: quote }).select('id');
  if (error) bad(friendly(error));
  if (!data?.length) bad('This rate is not there any more. Load the page again.');
  revalidatePath('/', 'layout');
  return go(`${HOME}/${quote}`, 'ok', status === 'Received' ? `Rate from ${name} saved.` : status === 'Waiting' ? `Waiting for the rate of ${name}.` : `Saved: ${name} gave no rate.`);
}
/** Puts the lines of a supplier on the quotation, with our part added. Using the same rate again replaces its lines. */
export async function applyRate(fd: FormData) {
  const { id, settings } = await team(fd), rid = str(fd, 'rate') ?? '', percent = num(fd, 'percent'), how = oneOf(fd, 'how', ['markup', 'margin'] as const) ?? 'markup', only = str(fd, 'only') === '1', rates = ratesOf(settings);
  await act(fd, HOME, 'The rate is on the quotation. Check the prices.', async (sb) => {
    if (percent == null || priceFor(1, percent, how) == null) return { message: how === 'margin' ? 'Enter a margin from 0 to 99%.' : 'Enter a markup from 0 to 1000%.' };
    const [a, b] = await Promise.all([sb.from('quotations').select('*').eq('id', id).eq('archived', false).eq('status', 'Draft').maybeSingle(), sb.from('supplier_rates').select('*, rate_suppliers(name)').eq('id', isId(rid) ? rid : id).eq('quotation_id', id).eq('archived', false).eq('status', 'Received').maybeSingle()]);
    if (a.error || b.error) return a.error ?? b.error;
    const q = a.data, r = b.data; if (!q || !r) return { message: 'The quotation is not a draft any more, or the rate is gone. Load the page again.' };
    const cur = q.currency.trim(), cc = r.currency.trim(), cr = cc === cur ? q.fx_rate : rates[cc] || 1, fx = cc === cur ? 1 : cr / q.fx_rate;
    const kept = linesOf(q).filter((l) => l.r !== r.id && !(only && l.r));
    const lines = [...kept, ...rateLines(r).map((l): Line => ({ d: l.d, unit: l.unit ?? null, qty: l.qty, cost: l.cost, cc, cr, price: priceFor(l.cost * fx, percent, how)!, tx: true, s: r.rate_suppliers?.name ?? null, r: r.id }))];
    if (lines.length > MAX_LINES) return { message: `A quotation has up to ${MAX_LINES} lines. Take some out first.` };
    // Somebody else may have saved the quotation in the meantime: then nothing is changed.
    const { data, error } = await sb.from('quotations').update({ lines: lines as unknown as NonNullable<Json> }).eq('id', id).eq('updated_at', q.updated_at).eq('status', 'Draft').select('id');
    return error ?? (data.length ? undefined : { message: 'Somebody just changed this quotation. Load the page again.' });
  });
}
export async function archiveRate(fd: FormData) {
  const { id } = await team(fd);
  await act(fd, RATES, 'Rate archived.', async (sb) => { const { data, error } = await sb.from('supplier_rates').update({ archived: true }).eq('id', id).eq('archived', false).select('id'); return error ?? (data.length ? undefined : { message: 'This rate is not there any more.' }); });
}
export async function saveSupplier(fd: FormData) {
  const { id } = await team(fd), name = str(fd, 'name')?.slice(0, 200);
  if (!name) go(RATES, 'err', 'Enter the name of the supplier.');
  const row = { name, ...contact(fd), notes: str(fd, 'notes')?.slice(0, 2000) ?? null };
  await act(fd, RATES, `${name} saved.`, async (sb) => {
    const { data, error } = id ? await sb.from('rate_suppliers').update(row).eq('id', id).select('id') : await sb.from('rate_suppliers').insert(row).select('id');
    return error?.code === '23505' ? { message: 'There is already a supplier with that name.' } : error ?? (data?.length ? undefined : { message: 'This supplier is not there any more.' });
  });
}
