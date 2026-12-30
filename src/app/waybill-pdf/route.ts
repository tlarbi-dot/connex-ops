import { NextResponse, type NextRequest } from 'next/server';
import { requireMe } from '@/lib/auth';
import { isId, loadSettings } from '@/lib/data';
import { canWork } from '@/lib/roles';
import { db } from '@/lib/supabase/server';
import { company, MAX_PRINT } from '@/lib/waybill/parts';
import { waybillPdf } from '@/lib/waybill/pdf';

/** One or more waybills as a PDF: ?ids=a,b (or ids=a&ids=b), with print=1 to open the print window, or download=1 to save the file. */
export async function GET(req: NextRequest) {
  const me = await requireMe(), q = req.nextUrl.searchParams;
  const ids = [...new Set(q.getAll('ids').flatMap((v) => v.split(',')))].filter(isId);
  const say = (t: string, status: number) => new NextResponse(t, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  if (!ids.length) return say('Tick at least one waybill, then print.', 400);
  if (ids.length > MAX_PRINT) return say(`Print up to ${MAX_PRINT} waybills at a time.`, 400);
  const sb = db();
  const { data, error } = await sb.from('waybills').select('*').in('id', ids).eq('archived', false).neq('status', 'Cancelled');
  if (error) return say('The waybill could not be read. Try again.', 500);
  if (!data.length) return say('This waybill is cancelled or not there any more.', 404);
  const list = ids.flatMap((id) => data.find((w) => w.id === id) ?? []);
  const pdf = await waybillPdf(list, company(await loadSettings()), q.has('print'));
  // On paper the number may not change any more.
  const fresh = list.filter((w) => w.status === 'Draft').map((w) => w.id);
  if (fresh.length && canWork(me.profile.role, 'papers')) await sb.from('waybills').update({ status: 'Printed' }).in('id', fresh).eq('status', 'Draft');
  const name = list.length === 1 ? `Waybill ${list[0]!.waybill_no}.pdf` : `${list.length} waybills.pdf`;
  return new NextResponse(Buffer.from(pdf), { headers: { 'Content-Type': 'application/pdf', 'Cache-Control': 'private, no-store',
    'Content-Disposition': `${q.has('download') ? 'attachment' : 'inline'}; filename="${name.replace(/[^\w .()-]/g, '_')}"` } });
}
