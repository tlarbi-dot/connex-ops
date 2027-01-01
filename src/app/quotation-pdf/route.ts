import { NextResponse, type NextRequest } from 'next/server';
import { requireMe } from '@/lib/auth';
import { isId, loadSettings, staffMap } from '@/lib/data';
import { canSeeCommercial } from '@/lib/roles';
import { db } from '@/lib/supabase/server';
import { company } from '@/lib/waybill/parts';
import { quotationPdf } from '@/lib/quotation/pdf';

/** One quotation as a PDF for the client: ?id=…, with print=1 to open the print window, or download=1 to save the file. */
export async function GET(req: NextRequest) {
  const me = await requireMe(), q = req.nextUrl.searchParams, id = q.get('id') ?? '', settings = await loadSettings();
  const say = (t: string, status: number) => new NextResponse(t, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  if (!canSeeCommercial(me.profile, settings)) return say('Quotations are only for the commercial team.', 403);
  if (!isId(id)) return say('This quotation does not exist.', 404);
  const { data, error } = await db().from('quotations').select('*').eq('id', id).eq('archived', false).maybeSingle();
  if (error) return say('The quotation could not be read. Try again.', 500);
  if (!data) return say('This quotation does not exist.', 404);
  if (data.price_total <= 0) return say('Add at least one line with a price first.', 400);
  const pdf = await quotationPdf(data, data.officer_id ? (await staffMap()).get(data.officer_id) ?? null : null, company(settings), q.has('print'));
  const name = `Quotation ${data.quote_no}${data.revision > 1 ? ` rev ${data.revision}` : ''} ${data.client}${data.status === 'Draft' ? ' DRAFT' : ''}`.replace(/[^\w .()-]/g, '_').slice(0, 120);
  return new NextResponse(Buffer.from(pdf), { headers: { 'Content-Type': 'application/pdf', 'Cache-Control': 'private, no-store', 'Content-Disposition': `${q.has('download') ? 'attachment' : 'inline'}; filename="${name}.pdf"` } });
}
