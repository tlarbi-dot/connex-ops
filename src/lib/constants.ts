import { Constants } from './database.types';

const E = Constants.public.Enums;
export const STAGES = E.shipment_status;
export type Stage = (typeof STAGES)[number];
export const stageNo = (s: Stage) => STAGES.indexOf(s) + 1;
export const nextStage = (s: Stage): Stage | null => STAGES[STAGES.indexOf(s) + 1] ?? null;

export const ENUMS = {
  role: E.user_role, desk: E.desk, risk: E.risk_rating, service: E.service_type, mode: E.transport_mode,
  docType: E.document_type, docStatus: E.document_status, payee: E.payee_type, priority: E.priority,
  payStatus: E.payment_status, cashStatus: E.cash_advance_status, transport: E.transport_status,
  movement: E.movement_type, cost: E.cost_category, invoice: E.invoice_status, exception: E.exception_type,
  rootCause: E.root_cause, actionSource: E.action_source, actionStatus: E.action_status,
};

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
  'Part-paid': 'warn', Open: 'warn', 'In progress': 'info', Done: 'ok',
  Critical: 'bad', High: 'warn', Routine: 'mute', Low: 'ok', Medium: 'warn',
  Closed: 'ok', Invoiced: 'ok',
};
export const pill = (v?: string | null) => PILL[v ?? ''] ?? 'mute';

export const ESCALATION = ['', 'Desk', 'Desk lead', 'Operations Manager', 'Managing Director'];
