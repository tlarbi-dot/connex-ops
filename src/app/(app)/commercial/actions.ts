'use server';
import { revalidatePath } from 'next/cache';
import { act, backPath, date, friendly, go, num, oneOf, str } from '@/lib/action';
import { requireMe } from '@/lib/auth';
import { isId, loadSettings } from '@/lib/data';
import { CURRENCIES } from '@/lib/constants';
import { ratesOf } from '@/lib/metrics';
import { canSeeCommercial, canWrite } from '@/lib/roles';
import { db } from '@/lib/supabase/server';
import { HOW, MAX_LINES, type Line } from '@/lib/quotation/parts';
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
/** Lines that are completely empty are left out. */
async function save(fd: FormData): Promise<never> {
  const { me, settings, id } = await team(fd), currency = oneOf(fd, 'currency', CURRENCIES) ?? 'GHS', rates = ratesOf(settings), fx = currency === 'GHS' ? 1 : num(fd, 'fx_rate') || rates[currency] || 0;
  const bad = (t: string): never => { throw new Refused(t); };
  if (!canWrite(me.role)) bad('Your role can view but not change.');
  if (!(fx > 0)) bad(`Enter the exchange rate for ${currency}.`);
  let raw: Record<string, unknown>[] = [];
  try { const v: unknown = JSON.parse(str(fd, 'lines') ?? '[]'); if (Array.isArray(v)) raw = v as typeof raw; } catch { bad('The lines could not be read. Nothing was saved.'); }
  const n = (v: unknown) => { const t = String(v ?? '').replace(/,/g, '').trim(); return t === '' ? null : Number(t); };
  const lines = raw.slice(0, MAX_LINES + 1).flatMap((r): Line[] => {
    const d = String(r.d ?? '').trim().slice(0, 300), price = n(r.price), cost = n(r.cost), qty = n(r.qty) ?? 1, cc = CURRENCIES.find((c) => c === r.cc) ?? currency;
    if (!d && price == null && cost == null) return [];
    if (!d) bad('Every line needs a description.');
    if (![price ?? 0, cost ?? 0, qty].every((v) => Number.isFinite(v) && v >= 0) || qty === 0) bad(`Check the numbers on the line “${d.slice(0, 60)}”.`);
    return [{ d, unit: String(r.unit ?? '').trim().slice(0, 30) || null, qty, price: price ?? 0, cost, cc, cr: cc === currency ? fx : rates[cc] || 1, tx: r.tx !== false }];
  });
  if (lines.length > MAX_LINES) bad(`A quotation has up to ${MAX_LINES} lines.`);
  const client = str(fd, 'client') ?? bad('Enter the name of the client.'), requested = date(fd, 'requested_on') ?? bad('Enter the day the client asked.');
  const sb = db();
  // The name of a customer we know links the quotation to that customer.
  const known = await sb.from('customers').select('id, name').eq('archived', false).ilike('name', client.replace(/[\\%_]/g, '\\$&')).limit(1);
  if (known.error) bad(friendly(known.error));
  const officer = str(fd, 'officer_id'), customer = known.data?.[0];
  const row = { client: customer?.name ?? client, customer_id: customer?.id ?? null, contact: str(fd, 'contact'), email: str(fd, 'email'), phone: str(fd, 'phone'), officer_id: officer && isId(officer) ? officer : me.id,
    requested_on: requested, valid_until: date(fd, 'valid_until'), service: str(fd, 'service'), route_from: str(fd, 'route_from'), route_to: str(fd, 'route_to'), cargo: str(fd, 'cargo'), volume: str(fd, 'volume'),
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
