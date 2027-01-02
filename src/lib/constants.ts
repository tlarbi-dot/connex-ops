import { Constants } from './database.types';

const E = Constants.public.Enums;
export const STAGES = E.shipment_status;
export type Stage = (typeof STAGES)[number];
export const stageNo = (s: Stage) => STAGES.indexOf(s) + 1;
/** Statuses a service normally passes by. They can still be chosen by hand. */
const SKIPS: Partial<Record<string, Stage[]>> = {
  Export: ['Payment Pending', 'Release Pending'],
  Transport: ['Assessment Completed', 'Payment Pending', 'Clearance in Progress', 'Release Pending', 'Released'],
  Warehouse: ['Assessment Completed', 'Payment Pending', 'Clearance in Progress', 'Release Pending', 'Released', 'Transport Arranged', 'In Transit'],
};
export const nextStage = (s: Stage, service: string): Stage | null =>
  STAGES.slice(STAGES.indexOf(s) + 1).find((x) => !SKIPS[service]?.includes(x)) ?? null;

interface Step { key: string; moves_to: Stage | null; date_column: string }
type Dates = { status: Stage; service_type: string; duty_paid_on: string | null; line_paid_on: string | null };
/** Finishing this step moves the file to a later stage, so the database asks for a reason. */
export function stepMoves(w: Step, s: Dates, dutySkipped = false): boolean {
  if (w.key === 'line_paid') return (!!s.duty_paid_on || dutySkipped) && stageNo(s.status) >= stageNo('Assessment Completed') && stageNo(s.status) < stageNo('Release Pending');
  return !!w.moves_to && stageNo(w.moves_to) > stageNo(s.status);
}
/** Opening this step again moves the file back: it is the furthest step that is done. */
export function undoMoves(w: Step, s: Dates, steps: Step[]): boolean {
  if (w.key === 'line_paid') return s.status === 'Release Pending';
  const dated = (x: Step) => !!(s as unknown as Record<string, string | null>)[x.date_column];
  const top = Math.max(0, ...steps.filter((x) => x.moves_to && stageNo(x.moves_to) <= stageNo(s.status) && dated(x)).map((x) => stageNo(x.moves_to!)));
  return !!w.moves_to && stageNo(w.moves_to) === top && s.status !== 'Documentation in Progress';
}

export const ENUMS = {
  role: E.user_role, desk: E.desk, risk: E.risk_rating, service: E.service_type, mode: E.transport_mode,
  docType: E.document_type, docStatus: E.document_status, payee: E.payee_type, priority: E.priority,
  payStatus: E.payment_status, cashStatus: E.cash_advance_status, transport: E.transport_status,
  movement: E.movement_type, cost: E.cost_category, invoice: E.invoice_status, exception: E.exception_type,
  rootCause: E.root_cause, actionSource: E.action_source, actionStatus: E.action_status,
};

/** The cost lines, in the order they are booked, as the team calls them. Every other name is the name in the database. */
type Cost = (typeof E.cost_category)[number];
const COST_NAMES: Partial<Record<Cost, string>> = { 'Shipping line': 'Shipping line charges', Terminal: 'Terminal charges', Duty: 'Duty payment', Other: 'Others' };
const COST_ORDER: Cost[] = ['Shipping line', 'Terminal', 'EPA fee', 'GSA fee', 'COC', 'Phyto fee', 'Demurrage', 'Detention', 'Duty', 'UCL', 'State warehouse rent', 'Port charges', 'Transport', 'Warehouse', 'Other'];
export const costName = (c: string) => COST_NAMES[c as Cost] ?? c;
export const COSTS = COST_ORDER.map((value) => ({ value, label: costName(value) }));
export const costOrder = (c: string) => COST_ORDER.indexOf(c as Cost);
/** Who is normally paid for a cost. */
export const payeeOf = (c: string): (typeof E.payee_type)[number] =>
  (({ Duty: 'Customs', 'Port charges': 'GPHA', Terminal: 'Terminal', 'Shipping line': 'Shipping Line', Demurrage: 'Shipping Line', Detention: 'Shipping Line', Transport: 'Transporter' }) as const)[c as 'Duty'] ?? 'Other';

export const PERMIT_STATUSES = ['Submitted', 'Approved', 'Partially Approved', 'Query', 'Rejected', 'N/A'] as const;
export const BOE_STATUSES = ['Submitted', 'Classification', 'Assessed', 'Post Entry', 'Correction Query', 'Appeal', 'Valuation', 'Risk Selectivity/Verification'] as const;
export const WAITING_ON = ['Customer', 'Customer duty payment', 'Customs', 'Regulatory agency', 'Shipping line', 'Accounts', 'Transporter', 'Terminal', 'Internal'] as const;

export const CURRENCIES = ['GHS', 'USD', 'EUR', 'GBP'];

/** Pill colour for any status value. */
const PILL: Record<string, string> = {
  Red: 'bad', Amber: 'warn', Green: 'ok',
  Missing: 'bad', Received: 'info', Verified: 'ok', Rejected: 'bad',
  Draft: 'mute', Submitted: 'warn', Approved: 'info', Paid: 'ok', Receipted: 'ok',
  Requested: 'warn', Issued: 'info', Retired: 'ok', Overdue: 'bad',
  Planned: 'mute', Dispatched: 'info', 'In transit': 'info', Delivered: 'ok', Cancelled: 'mute',
  'Part-paid': 'warn', 'To pay': 'warn', Accrued: 'info', Open: 'warn', 'In progress': 'info', Done: 'ok',
  Critical: 'bad', High: 'warn', Routine: 'mute', Low: 'ok', Medium: 'warn',
  Accepted: 'ok', Declined: 'bad', Sent: 'info', Expired: 'warn',
  Closed: 'ok', Invoiced: 'ok', Waiting: 'warn', 'No rate': 'mute', 'Out of date': 'bad',
};
export const pill = (v?: string | null) => PILL[v ?? ''] ?? 'mute';

export const ESCALATION = ['', 'Desk', 'Desk lead', 'Operations Manager', 'Managing Director'];
