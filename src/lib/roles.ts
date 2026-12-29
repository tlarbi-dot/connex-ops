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

/** Largest amount (GHS) a role may approve for a decision; null = no limit. */
export function limitFor(settings: Record<string, unknown>, key: string, role: Role): number | null {
  const limits = (settings[key] as { limits?: Record<string, number | null> } | undefined)?.limits ?? {};
  if (!(role in limits)) return 0;
  return limits[role] ?? null;
}
