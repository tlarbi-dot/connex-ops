'use server';

import { redirect } from 'next/navigation';
import { db } from '@/lib/supabase/server';
import { requireMe } from '@/lib/auth';
import { act, backPath, date, friendly, go, oneOf, str } from '@/lib/action';
import { every, isId, loadFacts, loadSettings, loadStaff } from '@/lib/data';
import { converter } from '@/lib/metrics';
import { targets } from '@/lib/sla';
import { canSeeMonthly, canWrite } from '@/lib/roles';
import { aiReady, writeReport } from '@/lib/ai';
import { briefing, finish, spanOf, type Point, type Report } from '@/lib/management';
import type { Json } from '@/lib/database.types';

const HOME = '/reports/management';
/** Every report costs money, so a stuck finger cannot order a hundred. */
const PER_DAY = 10;

/** Everybody here must be allowed to open the Monthly dashboard and to change things. The database checks both again. */
async function allowed() {
  const [me, settings] = [await requireMe(), await loadSettings()];
  if (!canSeeMonthly(me.profile, settings) || !canWrite(me.profile.role)) go('/dashboard', 'err', 'You do not have permission to do that.');
  return { me, settings };
}

/** Works out the figures, lets the AI write the text and saves both. */
export async function createReport(fd: FormData) {
  const { settings } = await allowed(), sb = db(), today = new Date().toISOString().slice(0, 10);
  const span = spanOf(str(fd, 'period') ?? '', today), cur = oneOf(fd, 'currency', ['GHS', 'USD'] as const) ?? 'GHS';
  if (!span) go(HOME, 'err', 'Choose a month or a week.');
  if (!aiReady()) go(HOME, 'err', 'The AI is not switched on yet.');
  const { count, error: failed } = await sb.from('management_reports').select('id', { count: 'exact', head: true }).gte('created_at', new Date(Date.now() - 86_400_000).toISOString());
  if (failed) go(HOME, 'err', friendly(failed));
  if ((count ?? 0) >= PER_DAY) go(HOME, 'err', `${PER_DAY} reports were written in the last 24 hours. That is the limit, to keep the cost down. Try again tomorrow.`);

  const [facts, everybody, actual] = await Promise.all([loadFacts(), loadStaff(), every((a, b) => sb.from('shipments').select('id').eq('archived', false).not('actual_cost', 'is', null).order('id').range(a, b))]);
  const staff = everybody.filter((p) => p.active && p.role !== 'Viewer' && p.role !== 'Admin');
  const brief = briefing(facts, span, { conv: converter(settings, cur), cur, cfg: targets(settings), today, staff, actual: new Set(actual.map((s) => s.id)) });
  const r = await writeReport(brief.data);
  if ('error' in r) go(HOME, 'err', r.error);
  const report = finish(r.answer, brief, staff, today);
  if (!report) go(HOME, 'err', 'Claude gave no usable answer. Nothing was saved. Please try again.');
  const { data, error } = await sb.from('management_reports').insert({ period: span.key, currency: cur, figures: brief.figures as unknown as Json[], report: report as unknown as Json & object }).select('id').single();
  if (error) go(HOME, 'err', friendly(error));
  redirect(`${HOME}/${data.id}?ok=${encodeURIComponent('Report written. Read it through before you use it.')}`);
}

async function change(fd: FormData, okMsg: string, fn: (r: Report, sb: ReturnType<typeof db>) => Promise<Report | { message: string }>) {
  await allowed();
  const id = str(fd, 'id') ?? '';
  if (!isId(id)) go(HOME, 'err', 'That report is not there any more.');
  await act(fd, `${HOME}/${id}`, okMsg, async (sb) => {
    const { data, error } = await sb.from('management_reports').select('report').eq('id', id).eq('archived', false).single();
    if (error) return error;
    const next = await fn(data.report as unknown as Report, sb);
    if ('message' in next) return next;
    return (await sb.from('management_reports').update({ report: next as unknown as Json & object }).eq('id', id)).error;
  });
}
const lines = (fd: FormData, k: string) => (str(fd, k) ?? '').split(/\r?\n/).map((l) => l.replace(/^[\s•*-]+/, '').trim()).filter(Boolean);

export async function saveReport(fd: FormData) {
  const staff = await loadStaff();
  await change(fd, 'Report saved.', async (r) => {
    const headline = str(fd, 'headline'), summary = str(fd, 'summary');
    if (!headline || !summary) return { message: 'The main message and the summary cannot be empty. Nothing was changed.' };
    const actions: Point[] = [];
    for (let i = 0; i < 20 && fd.has(`what_${i}`); i++) {
      const what = str(fd, `what_${i}`), old = r.actions[i], person = staff.find((p) => p.id === str(fd, `owner_${i}`));
      if (what) actions.push({ what, why: str(fd, `why_${i}`) ?? '', owner: person?.full_name ?? '', owner_id: person?.id ?? null, due: date(fd, `due_${i}`), added: old?.added ?? false });
    }
    return { headline, summary, good: lines(fd, 'good'), concerns: lines(fd, 'concerns'), actions, check: r.check };
  });
}

/** Somebody looked at the numbers the app did not recognise. */
export async function markChecked(fd: FormData) { await change(fd, 'Marked as checked.', async (r) => ({ ...r, check: [] })); }

/** Puts one action point on the team's list of open actions. */
export async function addPoint(fd: FormData) {
  await change(fd, 'Added to Open actions.', async (r, sb) => {
    const i = Number(str(fd, 'n')), p = r.actions[i], description = str(fd, 'description');
    if (!p || !description) return { message: 'Write what must be done.' };
    if (p.added) return { message: 'This action point is already on the list.' };
    const { error } = await sb.from('actions').insert({ source: 'Management review', description, owner_id: str(fd, 'owner_id'), due: date(fd, 'due') });
    return error ?? { ...r, actions: r.actions.map((a, n) => (n === i ? { ...a, added: true } : a)) };
  });
}

export async function archiveReport(fd: FormData) {
  await allowed();
  await act(fd, backPath(fd, HOME), 'Report archived.', async (sb) => (await sb.from('management_reports').update({ archived: true }).eq('id', str(fd, 'id')!)).error);
}
