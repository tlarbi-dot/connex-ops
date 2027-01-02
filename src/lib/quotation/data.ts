import 'server-only';
import { cache } from 'react';
import { db } from '@/lib/supabase/server';
import { every, loadSettings, loadStaff, ok } from '@/lib/data';
import { requireMe } from '@/lib/auth';
import { canSeeCommercial } from '@/lib/roles';
import type { Client } from '@/components/QuoteForm';

/** Who is looking, and may they? For others the database gives nothing back either. */
export const commercial = cache(async () => { const me = (await requireMe()).profile, settings = await loadSettings(); return { me, settings, may: canSeeCommercial(me, settings) }; });
export const loadQuotations = cache(() => every((a, b) => db().from('quotations').select('*').eq('archived', false).order('created_at', { ascending: false }).order('id').range(a, b)));
export const loadSuppliers = cache(() => every((a, b) => db().from('rate_suppliers').select('*').eq('archived', false).order('name').order('id').range(a, b)));
/** What the form offers: our customers with their contact, and who can be the quotation officer. */
export async function formLists(officer?: string | null) {
  const { settings } = await commercial();
  const [suppliers, clients, staff] = await Promise.all([loadSuppliers(), every((a, b) => db().from('customers').select('name, contact_person, email, phone').eq('archived', false).order('name').order('id').range(a, b)), loadStaff()]);
  return { suppliers: suppliers.map((s) => s.name), clients: clients as Client[], staff: staff.filter((p) => p.id === officer || (p.active && canSeeCommercial(p, settings))).map((p) => ({ value: p.id, label: p.full_name })) };
}
/** The terms of the quotation made last, so that nobody types them twice. */
export const lastTerms = async () => ok(await db().from('quotations').select('terms').not('terms', 'is', null).eq('archived', false).order('created_at', { ascending: false }).limit(1)).data?.[0]?.terms ?? null;
