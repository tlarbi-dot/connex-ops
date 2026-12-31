import type { Facts } from './facts';
import { isWorking } from './facts';
import type { Role } from './roles';
import { aged, LIMIT } from './aging';
import { avgGap, completedOn, fileDate, onTimeClearance, sum, type Convert } from './metrics';
import { growth, monthName, outlook, shiftMonth } from './monthly';
import { alerts, type Targets } from './sla';

/*
 * The management report. The app works out every figure; the AI only writes the text.
 * Customers, staff and files go to the AI as "Customer A", "Officer 1" and "File 1". The real names are put back here.
 * Text that people typed (delay reasons, remarks, next actions) is never sent.
 */

const DAY = 86_400_000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
export interface Span { key: string; name: string; from: string; to: string; running: boolean; before: { name: string; from: string; to: string } }

/** '2026-12' = a month, '2026-12-27' = the week that ended on that Sunday. A month that is not over is compared with the same days of the month before. */
export function spanOf(key: string, today: string): Span | null {
  if (/^\d{4}-(0[1-9]|1[0-2])$/.test(key)) {
    if (key > today.slice(0, 7)) return null;
    const running = key === today.slice(0, 7), was = shiftMonth(key, -1), last = (k: string) => iso(Date.parse(`${shiftMonth(k, 1)}-01`) - DAY);
    const end = last(was), same = `${was}-${today.slice(8)}`, part = running && same < end;
    return { key, name: monthName(key), from: `${key}-01`, to: running ? today : last(key), running, before: { name: part ? `1–${Number(today.slice(8))} ${monthName(was)}` : monthName(was), from: `${was}-01`, to: part ? same : end } };
  }
  const t = Date.parse(key);
  if (!/^\d{4}-\d\d-\d\d$/.test(key) || Number.isNaN(t) || iso(t) !== key || new Date(t).getUTCDay() !== 0 || key >= today) return null;
  return { key, name: `Week to ${key.split('-').reverse().join('/')}`, from: iso(t - 6 * DAY), to: key, running: false, before: { name: 'the week before', from: iso(t - 13 * DAY), to: iso(t - 7 * DAY) } };
}
/** The last full weeks, newest first. */
export function weeksOf(today: string, n = 8) {
  const sunday = Date.parse(today) - (new Date(today).getUTCDay() || 7) * DAY;
  return Array.from({ length: n }, (_, i) => iso(sunday - i * 7 * DAY));
}

/** The same sums as the Monthly dashboard with "Finished", for any stretch of days. */
export function spanStats(rows: Facts[], from: string, to: string, conv: Convert, cfg: Targets) {
  const inside = (d: string | null | undefined) => !!d && d.slice(0, 10) >= from && d.slice(0, 10) <= to;
  const files = rows.filter((s) => inside(completedOn(s))), cleared = rows.filter((s) => inside(s.cleared_on)), invoiced = rows.filter((s) => inside(s.invoiced_at));
  const revenue = sum(files, (s) => conv(s.revenue, s.currency, s.fx_rate)), cost = sum(files, (s) => conv(s.cost, s.currency, s.fx_rate));
  return {
    files, cameIn: rows.filter((s) => inside(fileDate(s))), cleared, invoiced, teu: sum(files, (s) => s.teu), revenue, cost, profit: revenue - cost, margin: revenue ? ((revenue - cost) / revenue) * 100 : null,
    onTime: onTimeClearance(cleared, cfg).pct, arrivalToClear: avgGap(cleared, 'ata', 'cleared_on').avg, clearToInvoice: avgGap(invoiced, 'cleared_on', 'invoiced_at').avg,
  };
}

export interface Figure { label: string; value: string; before: string }
export interface Person { id: string; full_name: string; role: Role }
const r0 = (v: number) => Math.round(v), r1 = (v: number | null) => (v === null ? null : Math.round(v * 10) / 10);
const letters = (i: number): string => (i < 26 ? String.fromCharCode(65 + i) : letters(Math.floor(i / 26) - 1) + letters(i % 26));

/** Everything the AI is told, the names behind the codes, and the figures shown at the top of the report. */
export function briefing(all: Facts[], span: Span, o: { conv: Convert; cur: string; cfg: Targets; today: string; staff: Person[]; actual: Set<string> }) {
  const { conv, cfg, cur, today } = o, now = spanStats(all, span.from, span.to, conv, cfg), was = spanStats(all, span.before.from, span.before.to, conv, cfg);
  const names: Record<string, string> = {}, seen = new Map<string, string>(), count = { Customer: 0, Officer: 0, File: 0 };
  const code = (kind: keyof typeof count, id: string, name: string) => {
    const known = seen.get(kind + id);
    if (known) return known;
    const i = count[kind]++, c = `${kind} ${kind === 'Customer' ? letters(i) : i + 1}`;
    seen.set(kind + id, c); names[c] = name;
    return c;
  };
  const customer = (s: Facts) => code('Customer', s.customer_id, s.customer_name);
  const money = (l: Facts[]) => r0(sum(l, (s) => conv(s.revenue, s.currency, s.fx_rate)));

  const group = (l: Facts[]) => { const m = new Map<string, Facts[]>(); for (const s of l) m.set(s.customer_id, [...(m.get(s.customer_id) ?? []), s]); return m; };
  const mine = group(now.files), theirs = group(was.files);
  const customers = [...new Set([...mine.keys(), ...theirs.keys()])].map((id) => {
    const a = spanStats(mine.get(id) ?? [], span.from, span.to, conv, cfg), b = theirs.get(id) ?? [];
    return { s: (mine.get(id) ?? b)[0]!, files: a.files.length, revenue: a.revenue, profit: a.profit, margin: a.margin, before: money(b) };
  }).sort((a, b) => b.revenue - a.revenue || b.before - a.before);

  const open = all.filter(isWorking), late = alerts(all, cfg).filter((a) => a.top.severity === 'bad'), old = all.flatMap((s) => aged(s, today)).filter((a) => a.days > LIMIT);
  const waits = all.filter((s) => isWorking(s) && completedOn(s) && !s.invoiced_at), problems = new Map<string, number>(), stages = new Map<string, number>();
  const kinds: Record<string, string> = { boe: 'Customs declaration not assessed in time', permit: 'Permit query, rejection or delay', clear: 'Clearance late', demurrage: 'On demurrage or almost', invoice: 'Not invoiced in time', payment: 'Payment due or overdue', action: 'Next action late' };
  for (const a of late) problems.set(kinds[a.top.key] ?? 'Other', (problems.get(kinds[a.top.key] ?? 'Other') ?? 0) + 1);
  for (const s of open) stages.set(s.status, (stages.get(s.status) ?? 0) + 1);
  const lateIds = new Set(late.map((a) => a.s.id));
  const staff = o.staff.map((p) => { const own = open.filter((s) => s.assigned_officer_id === p.id); return { person: code('Officer', p.id, p.full_name), role: p.role, open_files: own.length, late_files: own.filter((s) => lateIds.has(s.id)).length }; });

  const change = (a: number | null, b: number | null) => { const g = a === null || b === null ? null : growth(a, b); return g === null ? null : r0(g); };
  const line = (label: string, a: number | null, b: number | null, unit = '') => ({ label, unit, this_period: a, period_before: b, change_pct: unit === '%' ? null : change(a, b) });
  const lines = [
    line('Files finished', now.files.length, was.files.length), line('Files that came in', now.cameIn.length, was.cameIn.length), line('Files cleared', now.cleared.length, was.cleared.length), line('Files invoiced', now.invoiced.length, was.invoiced.length),
    line('TEU finished', r0(now.teu), r0(was.teu)), line('Revenue', r0(now.revenue), r0(was.revenue), cur), line('Cost', r0(now.cost), r0(was.cost), cur), line('Net profit', r0(now.profit), r0(was.profit), cur), line('Margin', r1(now.margin), r1(was.margin), '%'),
    line('Cleared on time', r1(now.onTime), r1(was.onTime), '%'), line('Average from arrival to cleared', r1(now.arrivalToClear), r1(was.arrivalToClear), 'days'), line('Average from cleared to invoiced', r1(now.clearToInvoice), r1(was.clearToInvoice), 'days'),
  ];
  const show = (v: number | null, unit: string) => (v === null ? '—' : unit === cur ? `${cur} ${v.toLocaleString('en-GB')}` : `${v.toLocaleString('en-GB')}${unit === '%' ? '%' : unit ? ` ${unit}` : ''}`);
  const next = span.key.length === 7 ? outlook(all, span.key, today, conv) : null;

  const data = {
    period: { name: span.name, from: span.from, to: span.to, still_running: span.running, compared_with: span.before.name }, today, currency: cur,
    figures: lines,
    targets: { arrival_to_cleared_days: cfg.arrivalToClearDays, cleared_on_time_pct: cfg.onTimePct },
    services: [...new Set(now.files.map((s) => s.service_type))].map((t) => { const a = spanStats(now.files.filter((s) => s.service_type === t), span.from, span.to, conv, cfg); return { service: t, files: a.files.length, revenue: r0(a.revenue), net_profit: r0(a.profit), margin_pct: r1(a.margin) }; }),
    customers: customers.slice(0, 12).map((c) => ({ customer: customer(c.s), files: c.files, revenue: r0(c.revenue), share_of_revenue_pct: now.revenue ? r0((c.revenue / now.revenue) * 100) : null, net_profit: r0(c.profit), margin_pct: r1(c.margin), revenue_before: c.before })),
    how_sure: { files_finished: now.files.length, with_own_costs_booked: now.files.filter((s) => o.actual.has(s.id)).length, without_a_price: now.files.filter((s) => !s.revenue).length, with_a_price_but_no_cost: now.files.filter((s) => s.revenue && !s.cost).length },
    ...(next && { next_month: { files_moving_on: next.moving.files, revenue_moving_on: r0(next.moving.revenue), new_files_expected: next.fresh.files, revenue_expected_in_all: r0(next.total.revenue) } }),
    position_today: {
      open_files: open.length, open_files_by_status: Object.fromEntries(stages),
      finished_not_invoiced: { files: waits.length, worth: money(waits) }, invoiced_not_closed: all.filter((s) => s.status === 'Invoiced').length,
      older_than_30_days: Object.fromEntries((['clear', 'invoice', 'close', 'idle'] as const).map((k) => [{ clear: 'not_cleared', invoice: 'not_invoiced', close: 'not_closed', idle: 'no_activity' }[k], old.filter((a) => a.kind === k).length])),
      late_files: late.length, late_files_by_problem: Object.fromEntries(problems),
      worst_late_files: late.slice(0, 15).map(({ s, top }) => ({ file: code('File', s.id, s.file_ref), customer: customer(s), officer: s.assigned_officer_id ? code('Officer', s.assigned_officer_id, s.assigned_officer_name ?? 'the officer') : null, service: s.service_type, status: s.status, problem: top.label, worth: money([s]) })),
    },
    staff,
  };
  return { data, names, figures: lines.map((l): Figure => ({ label: l.label, value: show(l.this_period, l.unit), before: show(l.period_before, l.unit) })) };
}

export interface Point { what: string; why: string; owner: string; owner_id: string | null; due: string | null; added: boolean }
export interface Report { headline: string; summary: string; good: string[]; concerns: string[]; actions: Point[]; /** What a person must look at before using the report. */ check: string[] }

export const INSTRUCTIONS = `You write the management report of a clearing and forwarding company in Ghana (Tema port and Kotoka airport). The reader is the Managing Director, who presents it to management. You get the figures of one period as JSON; the app worked them out.

Write in plain, businesslike English that a non-specialist follows at once. Lead with what matters most to the company, not with a list of every figure.

Figures
- Use only figures that are in the JSON, exactly as given. Do not add, subtract, average or estimate. Where change_pct is null, name both figures instead of a percentage.
- Write money as the currency code and the amount, such as USD 45,000.
- "position_today" is how things stand today, not at the end of the period. Say so when you use it.
- "how_sure" says how complete the figures are. When files have no price, no cost or no own costs booked, say in the summary that revenue or margin may change.
- If the period is still running, say that it is not over.
- The figures show what happened, not why. Do not present a cause as a fact; when a cause needs finding out, make that an action point.

Names
- Customers, staff and files have codes: "Customer A", "Officer 1", "File 1". Write each code in full every time, never "Customers A and B" or "Files 1 to 3".

Fields
- headline: one sentence with the main message.
- summary: three to six sentences, in one or two paragraphs.
- good: up to five things that went well, one sentence each, with the figure that shows it. Leave it empty rather than inventing praise.
- concerns: up to five risks or problems, most serious first, one sentence each, with the figure that shows it.
- actions: three to eight action points, most urgent first. "what" is one concrete task that somebody can finish and tick off. "why" is one sentence with the figure behind it. "owner" is the code of one person from "staff" whose role fits the task. "days" is how many days from today it should take.`;

const text = { type: 'string' } as const, texts = { type: 'array', items: text } as const;
export const SCHEMA = {
  type: 'object', additionalProperties: false, required: ['headline', 'summary', 'good', 'concerns', 'actions'],
  properties: {
    headline: text, summary: text, good: texts, concerns: texts,
    actions: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['what', 'why', 'owner', 'days'], properties: { what: text, why: text, owner: text, days: { type: 'integer' } } } },
  },
} as const;

const CODE = /\b(?:Customer [A-Z]{1,2}|Officer \d+|File \d+)\b/g;
/** Every number in a text, without its sign, and how far it was rounded: 45k → 45,000 give or take 500. */
function numbers(t: string) {
  return [...t.matchAll(/(\d[\d,]*)(\.\d+)?(\s?(?:k|m|million|thousand)\b)?/gi)].map((m) => {
    const u = m[3]?.trim().toLowerCase(), by = !u ? 1 : u === 'k' || u === 'thousand' ? 1000 : 1e6;
    return { raw: m[0].trim().replace(/,$/, ''), v: Number(m[1]!.replace(/,/g, '') + (m[2] ?? '')) * by, off: (by * 10 ** -(m[2] ? m[2].length - 1 : 0)) / 2 };
  });
}
/** The numbers in what the AI wrote that are not in what it was given. */
export function strangers(written: string, data: unknown): string[] {
  const known = numbers(JSON.stringify(data).replace(CODE, '')).map((n) => n.v);
  return [...new Set(numbers(written.replace(CODE, '')).filter((n) => !known.some((k) => Math.abs(k - n.v) <= n.off + 1e-9)).map((n) => n.raw))];
}

/** Checks the answer of the AI, puts the names back and lists what a person should look at. Null when it cannot be used. */
export function finish(raw: unknown, b: ReturnType<typeof briefing>, staff: Person[], today: string): Report | null {
  const a = raw as Record<string, unknown> | null, s = (v: unknown, max = 600) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  if (!a || typeof a !== 'object' || !s(a.headline) || !s(a.summary, 4000)) return null;
  const list = (v: unknown, max: number) => (Array.isArray(v) ? v.slice(0, max) : []);
  const points = list(a.actions, 10).map((p) => p as Record<string, unknown>).filter((p) => p && s(p.what));
  const all = [s(a.headline), s(a.summary, 4000), ...[...list(a.good, 8), ...list(a.concerns, 8)].map((v) => s(v)), ...points.flatMap((p) => [s(p.what), s(p.why)])].join('\n');
  const real = (t: string) => t.replace(CODE, (c) => b.names[c] ?? c);
  const unknown = [...new Set([...(all.match(CODE) ?? []).filter((c) => !(c in b.names)), ...(all.match(/\b(?:Customers [A-Z]{1,2}\b|Officers \d+|Files \d+(?=,? (?:and|to|or) \d|, \d))/g) ?? [])])];
  const odd = strangers(all, b.data);
  return {
    headline: real(s(a.headline)), summary: real(s(a.summary, 4000)), good: list(a.good, 8).map((v) => real(s(v))).filter(Boolean), concerns: list(a.concerns, 8).map((v) => real(s(v))).filter(Boolean),
    actions: points.map((p) => {
      const owner = real(s(p.owner, 80)), d = Number(p.days);
      return { what: real(s(p.what)), why: real(s(p.why)), owner, owner_id: staff.find((x) => x.full_name === owner)?.id ?? null, due: iso(Date.parse(today) + Math.min(90, Math.max(1, Number.isFinite(d) ? Math.round(d) : 7)) * DAY), added: false };
    }),
    check: [...(odd.length ? [`These numbers are not in the app’s figures: ${odd.join(', ')}.`] : []), ...(unknown.length ? [`These codes have no name behind them: ${unknown.join(', ')}.`] : [])],
  };
}
