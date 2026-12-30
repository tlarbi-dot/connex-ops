import 'server-only';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { db } from '@/lib/supabase/server';
import { requireMe } from '@/lib/auth';
import { canWrite } from '@/lib/roles';
import type { Uploaded } from '@/lib/upload';
import { toIsoDate, toIsoDateTime } from '@/lib/format';

export type SB = ReturnType<typeof db>;
export type Err = { message: string; code?: string } | null;

// ── form helpers ──────────────────────────────────────────────────────────
export const str = (fd: FormData, k: string): string | null => {
  const v = fd.get(k);
  return typeof v === 'string' && v.trim() !== '' ? v.trim() : null;
};
export const num = (fd: FormData, k: string): number | null => {
  const v = str(fd, k);
  if (v == null) return null;
  const x = Number(v.replace(/,/g, ''));
  return Number.isFinite(x) ? x : null;
};
export const bool = (fd: FormData, k: string) => fd.get(k) === 'on' || fd.get(k) === 'true';
/** A date that cannot be read stops the save: it must never empty a date that was there. */
const unread = (fd: FormData, v: string, how: string): never => go(backPath(fd), 'err', `“${v.slice(0, 30)}” is not a date. Write it as ${how}. Nothing was changed.`);
export const date = (fd: FormData, k: string): string | null => { const v = str(fd, k); return v ? toIsoDate(v) ?? unread(fd, v, 'DD/MM/YYYY') : null; };
export const dateTime = (fd: FormData, k: string): string | null => { const v = str(fd, k), t = toIsoDateTime(v); return v ? (t ? `${t}:00.000Z` : unread(fd, v, 'DD/MM/YYYY HH:MM')) : null; };
export const oneOf = <T extends string>(fd: FormData, k: string, list: readonly T[]): T | null => { const v = str(fd, k); return v && (list as readonly string[]).includes(v) ? (v as T) : null; };
/** Files are already in storage when a form arrives (see FileField); the form carries their reference. */
export const files = (fd: FormData, k: string): Uploaded[] => fd.getAll(k).flatMap((v) => {
  try {
    const u = JSON.parse(String(v)) as Uploaded;
    return /^[\w-]+\/[0-9a-f-]{36}-[\w.\-]+$/.test(u.path) ? [{ path: u.path, name: String(u.name).slice(0, 200), size: Math.round(Number(u.size)) || 0, sha256: /^[0-9a-f]{64}$/.test(u.sha256) ? u.sha256 : '' }] : [];
  } catch { return []; }
});
export const file = (fd: FormData, k: string): Uploaded | null => files(fd, k)[0] ?? null;

export function backPath(fd: FormData, fallback = '/dashboard'): string {
  const b = str(fd, 'back');
  return b && b.startsWith('/') && !b.startsWith('//') ? b : fallback;
}
export function go(path: string, kind: 'ok' | 'err', msg: string): never {
  const [p, q = ''] = path.split('?');
  const sp = new URLSearchParams(q);
  sp.delete('ok'); sp.delete('err');
  sp.set(kind, msg);
  redirect(`${p}?${sp.toString()}`);
}

const FRIENDLY: [RegExp, string][] = [
  [/row-level security|permission denied/i, 'You do not have permission to do that.'],
  [/payment_requests_no_self_approval/, 'You cannot approve your own payment request.'],
  [/cash_advances_no_self_approval/, 'You cannot approve your own cash advance.'],
  [/rejection_needs_reason|rejected_reason/, 'Give a reason when rejecting.'],
  [/receipt_needed/, 'Attach the receipt first.'],
  [/containers_no_format/, 'Container numbers are 4 letters and 7 digits, e.g. MSKU1234567.'],
  [/containers_shipment_no_key/, 'That container is already on this file.'],
  [/document_custody_one_holder/, 'Someone already has this document. It must be returned first.'],
  [/customers_tin_key/, 'Another customer already has that TIN.'],
  [/profiles_email_key/, 'Another staff member already has that email.'],
  [/invoices_invoice_no_key/, 'That invoice number is already used.'],
  [/handovers_different_people/, 'Hand over to someone else.'],
  [/resolved_needs_resolution/, 'Describe the resolution.'],
  [/shipments_register_no_key/, 'That register number is already used by another file.'],
  [/violates foreign key/, 'A linked record is missing.'],
  [/violates check constraint/, 'One of the values is not allowed. Check the numbers and dates.'],
];
export const friendly = (e: { message: string }) => FRIENDLY.find(([re]) => re.test(e.message))?.[1] ?? e.message;

/** Runs a database change and redirects back with a message. The change may give its own message with { ok }. */
export async function act(fd: FormData, fallback: string, okMsg: string, fn: (sb: SB) => Promise<Err | void | { ok: string }>) {
  const path = backPath(fd, fallback);
  const me = await requireMe();
  if (!canWrite(me.profile.role) && !path.startsWith('/account')) go(path, 'err', 'Your role can view but not change.');
  const e = await fn(db());
  if (e && 'message' in e) go(path, 'err', friendly(e));
  revalidatePath('/', 'layout');   // the numbers in the menu follow at once
  go(path, 'ok', e?.ok ?? okMsg);
}
