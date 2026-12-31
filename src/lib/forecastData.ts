import 'server-only';
import { db } from './supabase/server';
import { every, loadFacts } from './data';
import { completedOn, ratesOf } from './metrics';
import { costLine } from './ledger';
import { targets } from './sla';
import { assumptions, forecast, type Booked } from './forecast';
import { demurrage, type DmFile } from './demurrage';

/** The files with everything the forecast needs, and the two forecasts: the charges and the demurrage. */
export async function loadForecast(settings: Record<string, unknown>, wanted?: string) {
  const [facts, extra, costs, pays, containers] = await Promise.all([loadFacts(),
    every((a, b) => db().from('shipments').select('id, cif_value').eq('archived', false).not('cif_value', 'is', null).order('id').range(a, b)),
    every((a, b) => db().from('cost_lines').select('*').eq('archived', false).order('id').range(a, b)),
    every((a, b) => db().from('payment_requests').select('id, cost_line_id, amount, currency, fx_rate, status, deadline').eq('archived', false).order('id').range(a, b)),
    every((a, b) => db().from('containers').select('id, shipment_id, size_type, discharge_date, free_days, gated_out_at').eq('archived', false).order('id').range(a, b))]);
  const a = assumptions(settings), rates = ratesOf(settings), today = new Date().toISOString().slice(0, 10), rate = (c: string) => rates[c] || 1;
  const cif = new Map(extra.map((s) => [s.id, s.cif_value])), boxes = new Map<string, typeof containers>(), booked = new Map<string, Booked[]>();
  for (const c of containers) boxes.set(c.shipment_id, [...(boxes.get(c.shipment_id) ?? []), c]);
  for (const l of costs) {
    const c = costLine(l, pays), until = pays.filter((p) => c.waiting.some((w) => w.id === p.id) && p.deadline).map((p) => p.deadline!).sort()[0] ?? null;
    booked.set(l.shipment_id, [...(booked.get(l.shipment_id) ?? []), { category: l.category, text: `${l.description ?? ''} ${l.supplier ?? ''}`, left: c.left * l.fx_rate, deadline: until, state: c.state }]);
  }
  const names = [...new Map(facts.filter((s) => s.status !== 'Closed').map((s) => [s.customer_id, s.customer_name]))].map(([value, label]) => ({ value, label })).sort((p, q) => p.label.localeCompare(q.label));
  const customer = names.find((c) => c.value === wanted);
  const files: DmFile[] = facts.filter((s) => !customer || s.customer_id === customer.value).map((s) => { const own = boxes.get(s.id) ?? []; return { ...s, cleared: !!completedOn(s), cif_value: cif.get(s.id) ?? null, sizes: own.map((b) => b.size_type), costs: booked.get(s.id) ?? [],
    boxes: own.map((b) => ({ arrived: b.discharge_date, free: b.free_days, out: !!b.gated_out_at })) }; });
  return { a, today, names, customer, ...forecast(files, a, rate), late: demurrage(files, a, rate, targets(settings).defaultFreeDays, today) };
}
