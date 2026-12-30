import 'server-only';
import { cache } from 'react';
import { db } from './supabase/server';
import { getMe } from './auth';
import { canSeePrices } from './roles';
import type { Database, Tables } from './database.types';
import { WORKING, type Facts } from './facts';

export type Overview = Database['public']['Views']['open_shipments_overview']['Row'];
export type Staff = Pick<Tables<'profiles'>, 'id' | 'full_name' | 'role' | 'desk' | 'active'>;

/** Unwraps reads. If one failed, the page shows an error instead of looking empty. */
export function ok<T>(result: T): T {
  for (const r of Array.isArray(result) ? result : [result]) {
    const e = (r as { error?: { message: string } | null } | null)?.error;
    if (e) throw new Error(`Database: ${e.message}`);
  }
  return result;
}

/** A discount, write-off or credit above somebody's limit, with the names needed to show it. */
export const LIMIT_REQUEST = '*, shipments(file_ref), customers(name), invoices(invoice_no)';
export type LimitRequest = Tables<'limit_requests'> & { shipments: { file_ref: string } | null; customers: { name: string } | null; invoices: { invoice_no: string } | null };

export const isId = (v: string) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);

/** Reads a list to the end. Supabase returns at most 1,000 rows at a time and says nothing about the rest. The query needs a fixed order. */
export async function every<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>, size = 1000): Promise<T[]> {
  const all: T[] = [];
  for (let from = 0; ; from += size) {
    const { data } = ok(await page(from, from + size - 1));
    all.push(...(data ?? []));
    if ((data ?? []).length < size) return all;
  }
}

/** The newest rows of a long list, or all of them when asked (`Show all`). */
export const latest = async <T>(n: number, all: boolean, page: Parameters<typeof every<T>>[0]): Promise<T[]> => (all ? every(page) : ok(await page(0, n - 1)).data ?? []);

const now = () => new Date().toISOString();
/** Overdue is worked out when shown, so it is right even if the daily refresh_overdue() job is not set up. */
export const cashStatus = (c: Pick<Tables<'cash_advances'>, 'status' | 'retire_due'>) =>
  c.status === 'Issued' && c.retire_due && c.retire_due < now() ? ('Overdue' as const) : c.status;
export const invoiceStatus = (i: Pick<Tables<'invoices'>, 'status' | 'due_date'>) =>
  (i.status === 'Issued' || i.status === 'Part-paid') && i.due_date && i.due_date < now().slice(0, 10) ? ('Overdue' as const) : i.status;

export const loadStaff = cache(async (): Promise<Staff[]> => {
  const { data } = ok(await db().from('profiles').select('id, full_name, role, desk, active').eq('archived', false).order('full_name'));
  return data ?? [];
});

export const staffMap = cache(async () => new Map((await loadStaff()).map((s) => [s.id, s.full_name])));

export const loadSettings = cache(async (): Promise<Record<string, unknown>> => {
  const { data } = ok(await db().from('settings').select('key, value').eq('archived', false));
  return Object.fromEntries((data ?? []).map((s) => [s.key, s.value]));
});

export const loadOverview = cache(async (): Promise<Overview[]> => {
  return every((a, b) => db().from('open_shipments_overview').select('*').order('id').range(a, b));
});

/** Every file, open and closed. Supabase returns at most 1,000 rows at a time, so it is read in pages. */
export const loadFacts = cache(async (): Promise<Facts[]> =>
  (await every((a, b) => db().from('shipment_facts').select('*').order('created_at', { ascending: false }).order('id').range(a, b))) as unknown as Facts[]);

/** Only the files the team still works on: enough for the numbers in the menu, whatever page is open. */
export const loadWorkingFacts = cache(async (): Promise<Facts[]> =>
  (await every((a, b) => db().from('shipment_facts').select('*').in('status', WORKING).order('created_at', { ascending: false }).order('id').range(a, b))) as unknown as Facts[]);

/** A Field Clerk cannot read the tables that hold prices. The database gives them the same rows without the amounts. */
export const noPrices = cache(async () => { const role = (await getMe())?.profile?.role; return !!role && !canSeePrices(role); });

/** File numbers for the choices in forms, newest first. */
export const loadRefs = cache(async (open = false) => {
  // The view leaves archived files out and holds no amounts for a Field Clerk.
  if (await noPrices()) return (await loadFacts()).filter((s) => !open || s.status !== 'Closed').map((s) => ({ id: s.id, file_ref: s.file_ref }));
  return every((a, b) => { const q = db().from('shipments').select('id, file_ref').eq('archived', false); return (open ? q.neq('status', 'Closed') : q).order('created_at', { ascending: false }).order('id').range(a, b); });
});

/** What a new file starts with, from Limits & thresholds. */
export const formDefaults = (settings: Record<string, unknown>) => {
  const d = (settings['form_defaults'] ?? {}) as { port_of_discharge?: string; currency?: string; regimes?: string[] };
  return { port: d.port_of_discharge ?? '', currency: d.currency ?? 'GHS', regimes: d.regimes ?? [] };
};

/** How late a customer invoice is, against the days in Limits & thresholds. */
export function invoiceLate(i: Pick<Tables<'invoices'>, 'status' | 'due_date'>, settings: Record<string, unknown>): { cls: 'warn' | 'bad'; days: number } | null {
  if (invoiceStatus(i) !== 'Overdue' || !i.due_date) return null;
  const t = { amber_days: 0, red_days: 14, ...(settings['thresholds.invoice_overdue'] as { amber_days?: number; red_days?: number } | undefined) };
  const days = Math.floor((Date.now() - Date.parse(i.due_date)) / 86_400_000);
  return days >= t.red_days ? { cls: 'bad', days } : days >= t.amber_days ? { cls: 'warn', days } : null;
}

export const loadSteps = cache(async (): Promise<Tables<'work_steps'>[]> => {
  const { data } = ok(await db().from('work_steps').select('*').eq('archived', false).order('position'));
  return data ?? [];
});

export const loadCustomers = cache(async () => {
  const hide = await noPrices();
  return every((a, b) => (hide ? db().rpc('field_customers').select('id, name') : db().from('customers').select('id, name')).eq('archived', false).order('name').order('id').range(a, b));
});

/** How urgent an open file is: lower sorts first. */
export function urgency(o: Overview): number {
  let u = 100;
  if (o.free_time_rag === 'Red') u -= 50;
  if (o.payment_rag === 'Red') u -= 40;
  if (o.next_action_overdue) u -= 30;
  if (o.free_time_rag === 'Amber') u -= 20;
  if (o.payment_rag === 'Amber') u -= 15;
  if (!o.assigned_officer_id) u -= 5;
  return u + (o.free_days_left ?? 30) / 100;
}

export const hasRed = (o: Overview) => o.free_time_rag === 'Red' || o.payment_rag === 'Red' || !!o.next_action_overdue;
