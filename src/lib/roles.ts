import type { Enums } from './database.types';

export type Role = Enums<'user_role'>;
const MANAGERS: Role[] = ['Admin', 'Managing Director', 'Operations Manager'];
const MONEY: Role[] = ['Finance', ...MANAGERS];

/** These only decide which buttons to show. The database enforces the real rules. */
export const isManager = (r?: Role | null) => !!r && MANAGERS.includes(r);
/** Approval limits belong to the Managing Director alone. */
export const canSetLimits = (r?: Role | null) => r === 'Managing Director';
/** Who may supervise a file as its desk lead. */
export const canLead = (r?: Role | null) => !!r && ['Desk Lead', 'Operations Manager', 'Managing Director'].includes(r);
export const canPay = (r?: Role | null) => !!r && MONEY.includes(r);
/** Finance and Performance figures: managers, finance and read-only viewers. */
export const canSeeFinance = (r?: Role | null) => canPay(r) || r === 'Viewer';
export const canReject = (r?: Role | null) => !!r && (r === 'Desk Lead' || MONEY.includes(r));
export const canWrite = (r?: Role | null) => !!r && r !== 'Viewer';

/** What the support team and invoicing may work on. Every other role that can write works on everything, as before. */
const AREAS: Partial<Record<Role, string[]>> = {
  'Documentation Officer': ['file', 'papers', 'check_papers', 'drop', 'costs', 'add_box'],
  'Customer Service Officer': ['file', 'papers', 'customers', 'drop', 'costs'],
  'Field Clerk': ['papers', 'field', 'drop'],
  'Invoicing Officer': ['file', 'costs', 'invoices', 'drop'],
};
export type Area = 'drop' | 'open_file' | 'file' | 'papers' | 'check_papers' | 'customers' | 'field' | 'add_box' | 'costs' | 'invoices' | 'payments' | 'cash';
/** Adding a container, without changing the ones that are there. */
export const canAddBox = (r?: Role | null) => canWork(r, 'field') || canWork(r, 'add_box');
/** The same list as can_work() in the database. */
export const canWork = (r: Role | null | undefined, area: Area) =>
  canWrite(r) && !(r === 'Support Team Leader' && area === 'invoices') && (AREAS[r!]?.includes(area) ?? true);
/** Prices, margin, payments and invoices are hidden from Field Clerks. */
export const canSeePrices = (r?: Role | null) => !!r && r !== 'Field Clerk';
/** The page that opens after signing in. */
export const homeOf = (r?: Role | null) => (r === 'Field Clerk' ? '/field' : '/dashboard');
/** Money received from customers is for finance and managers, not for the person who writes the invoice. */
/** The Finance page and the customer statements (SOA): the Managing Director only. The amounts on a single file follow canSeePrices. */
export const canSeeBooks = canSetLimits;
export const canReceive = (r?: Role | null) => canWork(r, 'invoices') && r !== 'Invoicing Officer';
/** Roles that never approve, so they have no limit to set. */
export const approves = (r: Role) => r !== 'Support Team Leader' && !(r in AREAS);

const DOC_PARTS = ['mode', 'bl_or_awb_no', 'shipping_line_or_airline', 'vessel_or_flight', 'voyage', 'port_of_loading', 'port_of_discharge', 'eta', 'ata', 'etd',
  'cargo_description', 'hs_codes', 'packages', 'weight_kg', 'cif_value', 'shipper', 'container_spec', 'regime',
  'permits', 'permit_agencies', 'permits_applied_on', 'permits_approved_on', 'permit_status', 'exemption_applied_on', 'exemption_approved_on', 'exemption_status',
  'declaration_no', 'boe_submitted_on', 'boe_assessed_on', 'boe_status',
  'do_no', 'do_valid_until', 'ucl_on', 'ucl_cleared_on', 'icums_status', 'icums_checked_at'];
/** The reasons of a delay, one for each part of a file. Everybody who works on files may fill them in. */
const DELAYS = ['delay_cargo', 'delay_permits', 'delay_customs', 'delay_line', 'delay_terminal', 'delay_clearance', 'delay_money'];
const PARTS: Partial<Record<Role, string[]>> = {
  'Documentation Officer': [...DOC_PARTS, ...DELAYS], 'Customer Service Officer': DELAYS, 'Field Clerk': DELAYS, 'Invoicing Officer': ['invoiced_at', 'invoice_sent_on', 'operation_date', ...DELAYS],
};
/** May this role fill in this box of a file? The same list as private.file_parts() in the database. */
export const canFill = (r: Role | null | undefined, column: string) => canWrite(r) && (PARTS[r!]?.includes(column) ?? true);

const chosen = (settings: Record<string, unknown>, key: string) => (settings[key] as { people?: string[] } | undefined)?.people ?? [];
/** The Monthly dashboard: the Managing Director, and who they chose. Never a Field Clerk, who sees no prices. */
export const monthlyPeople = (settings: Record<string, unknown>) => chosen(settings, 'access.monthly');
export const canSeeMonthly = (p: { id: string; role: Role }, settings: Record<string, unknown>) =>
  p.role === 'Managing Director' || (canSeePrices(p.role) && monthlyPeople(settings).includes(p.id));
/** The Cash flow forecast works the same way, with its own list of people. */
export const forecastPeople = (settings: Record<string, unknown>) => chosen(settings, 'access.forecast');
export const canSeeForecast = (p: { id: string; role: Role }, settings: Record<string, unknown>) =>
  p.role === 'Managing Director' || (canSeePrices(p.role) && forecastPeople(settings).includes(p.id));

/** The Commercial pages (quotations and their tracker) too, with their own list of people. The same rule as can_see_commercial() in the database. */
export const commercialPeople = (settings: Record<string, unknown>) => chosen(settings, 'access.commercial');
export const canSeeCommercial = (p: { id: string; role: Role }, settings: Record<string, unknown>) =>
  p.role === 'Managing Director' || (canSeePrices(p.role) && commercialPeople(settings).includes(p.id));

/** Which limit in Settings a request falls under. */
export const LIMIT_KEYS: Record<string, string> = {
  Quote: 'authority.quote_discount', Invoice: 'authority.quote_discount', 'Write-off': 'authority.cost_write_off',
  'Credit terms': 'authority.credit_extension', 'Due date': 'authority.credit_extension',
};
/** May this person approve this request? The database works the figure out again and has the last word. */
export function canDecide(q: { kind: string; measure: number; requested_by: string | null }, meId: string, role: Role, settings: Record<string, unknown>) {
  if (q.requested_by === meId || !approves(role)) return false;
  const limit = limitFor(settings, LIMIT_KEYS[q.kind], role);
  return limit === null || (limit > 0 && q.measure <= limit);
}

/** Largest amount (GHS) a role may approve for a decision; null = no limit. */
export function limitFor(settings: Record<string, unknown>, key: string, role: Role): number | null {
  const limits = (settings[key] as { limits?: Record<string, number | null> } | undefined)?.limits ?? {};
  if (!(role in limits)) return 0;
  return limits[role] ?? null;
}
