import { completedOn } from '@/lib/metrics';
import { permitsOf } from '@/lib/permits';
import { requireMe } from '@/lib/auth';
import { loadFacts, loadSettings } from '@/lib/data';
import { applyFilters, boardFiles } from '@/lib/filters';
import type { Facts } from '@/lib/facts';
import { canSeeFinance } from '@/lib/roles';
import { regimeOf } from '@/lib/regime';
import { evaluate, targets, worst } from '@/lib/sla';
import { fmtDate } from '@/lib/format';
import { fileName, writeXlsx } from '@/lib/xlsx';

type Col = [string, (s: Facts) => string | number | null | undefined];
const day = (v?: string | null) => v?.slice(0, 10);
/** Text that starts like a formula is quoted, so Excel never runs it from a CSV. */
const cell = (v: unknown) => {
  if (v == null) return '';
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) return fmtDate(v);
  const s = typeof v === 'number' ? String(v) : /^[=+\-@\t\r]/.test(String(v)) ? `'${v}` : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** The list on screen, with the same filters, as Excel or CSV. */
export async function GET(req: Request) {
  const me = await requireMe();
  const p = Object.fromEntries(new URL(req.url).searchParams);
  const [all, settings] = await Promise.all([loadFacts(), loadSettings()]);
  const cfg = targets(settings);
  const rows = p.view === 'board' ? boardFiles(all, { customer: p.customer, late: p.late === '1', mine: p.mine === '1' }, cfg, me.profile.id) : applyFilters(all, p, cfg, me.profile.id);
  const cols: Col[] = [
    ['File', (s) => s.file_ref], ['Register no.', (s) => s.register_no], ['Service', (s) => s.service_type], ['Mode', (s) => s.mode], ['Regime', (s) => regimeOf(s)], ['Stage', (s) => s.status],
    ['Late or not', (s) => worst(evaluate(s, cfg)).text.replace(/^\S+ /, '')], ['Problem', (s) => evaluate(s, cfg)[0]?.problem], ['Customer', (s) => s.customer_name], ['Shipper', (s) => s.shipper], ['Cargo', (s) => s.cargo_description],
    ['BL / AWB', (s) => s.bl_or_awb_no], ['Containers', (s) => s.container_nos?.join(', ') || s.container_spec], ['TEU', (s) => s.teu], ['Line', (s) => s.shipping_line_or_airline], ['Vessel', (s) => s.vessel_or_flight], ['Voyage', (s) => s.voyage],
    ['Pre-alert', (s) => s.pre_alert_on], ['Opened', (s) => s.opened_on], ['ETD', (s) => s.etd], ['ETA', (s) => s.eta], ['ATA', (s) => s.ata],
    ['Permits', (s) => s.permit_agencies], ['Permits applied', (s) => s.permits_applied_on], ['Permits approved', (s) => s.permits_approved_on], ['Permit status', (s) => s.permit_status],
    ['Dates per permit', (s) => permitsOf(s).map((p) => `${p.name}: submitted ${p.submitted_on ? fmtDate(p.submitted_on) : '—'}, approved ${p.approved_on ? fmtDate(p.approved_on) : '—'}`).join('; ')],
    ['Declaration', (s) => s.declaration_no], ['BOE submitted', (s) => s.boe_submitted_on], ['BOE assessed', (s) => s.boe_assessed_on], ['BOE status', (s) => s.boe_status], ['Duty paid', (s) => s.duty_paid_on],
    ['Line requested', (s) => s.line_requested_on], ['Line paid', (s) => s.line_paid_on], ['DO requested', (s) => s.do_requested_on], ['Terminal charges requested', (s) => s.terminal_requested_on], ['Terminal charges paid', (s) => s.terminal_paid_on], ['Trucks requested', (s) => s.trucks_requested_on], ['Trucks received', (s) => s.trucks_received_on],
    ['Cleared', (s) => s.cleared_on], ['Delivered', (s) => day(s.delivered_at)], ['Invoiced', (s) => day(s.invoiced_at)], ['Closed', (s) => day(s.closed_at)], ['Operation date', (s) => s.operation_date], ['Operation month', (s) => completedOn(s)?.slice(0, 7) ?? 'Moves on'],
    ['Officer', (s) => s.assigned_officer_name], ['Waiting on', (s) => s.waiting_on], ['Next action', (s) => s.next_action], ['Next action due', (s) => day(s.next_action_due)],
    ['Delay: cargo', (s) => s.delay_cargo], ['Delay: permits', (s) => s.delay_permits], ['Delay: customs', (s) => s.delay_customs], ['Delay: shipping line', (s) => s.delay_line], ['Delay: terminal', (s) => s.delay_terminal],
    ['Delay: trucks and clearance', (s) => s.delay_clearance], ['Delay: money', (s) => s.delay_money],
    ...(canSeeFinance(me.profile.role) ? ([['Currency', (s) => s.currency], ['Exchange rate', (s) => s.fx_rate], ['Revenue', (s) => s.revenue], ['Cost', (s) => s.cost], ['Margin', (s) => s.margin]] as Col[]) : []),
  ];
  const head = cols.map((c) => c[0]), body = rows.map((s) => cols.map((c) => c[1](s)));
  const csv = p.format === 'csv';
  const file = fileName(p.view === 'board' ? 'status board' : 'shipments', csv ? 'csv' : 'xlsx');
  const data = csv ? '\ufeff' + [head, ...body].map((r) => r.map(cell).join(',')).join('\r\n') : (writeXlsx('Shipments', head, body) as BodyInit);
  return new Response(data, { headers: { 'Content-Type': csv ? 'text/csv; charset=utf-8' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="${file}"`, 'Cache-Control': 'no-store' } });
}
