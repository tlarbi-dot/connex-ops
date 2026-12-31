'use server';
import { act, backPath, date, go, num, str } from '@/lib/action';
import { requireMe } from '@/lib/auth';
import { isId } from '@/lib/data';
import { count } from '@/lib/format';
import { canSeeBooks } from '@/lib/roles';
import { loadSoa } from '@/lib/soa-data';

const HOME = '/statements';
async function only(fd: FormData) {
  if (!canSeeBooks((await requireMe()).profile.role)) go(backPath(fd, HOME), 'err', 'Only the Managing Director can record payments here.');
}

/** One file with an amount, or all ticked files in full. All are saved or none; the database refuses more than what is owed. */
export async function markPaid(fd: FormData) {
  await only(fd);
  const ids = [...new Set(fd.getAll('ids').map(String))].filter(isId), typed = num(fd, 'amount'), on = date(fd, 'received_on'), one = fd.has('amount');
  if (!ids.length) go(backPath(fd, HOME), 'err', 'Tick the files that were paid first.');
  if (!on) go(backPath(fd, HOME), 'err', 'Enter the date the money came in.');
  if (one && (ids.length !== 1 || !typed || typed <= 0)) go(backPath(fd, HOME), 'err', 'Enter the amount received.');
  const { lines } = await loadSoa();
  const rows = ids.flatMap((id) => { const l = lines.find((x) => x.file.id === id && !x.invoice && x.left > 0); return l ? [{ shipment_id: id, amount: one ? typed! : l.left, received_on: on, reference: str(fd, 'reference') }] : []; });
  if (rows.length !== ids.length) go(backPath(fd, HOME), 'err', 'One of these files is already paid. Nothing was saved. Look at the list again.');
  await act(fd, HOME, one ? 'Payment saved.' : `${count(rows.length, 'file')} marked as paid.`, async (sb) => (await sb.from('customer_receipts').insert(rows)).error);
}

export async function takeBack(fd: FormData) {
  await only(fd);
  await act(fd, HOME, 'Payment taken back.', async (sb) => {
    const { data, error } = await sb.from('customer_receipts').update({ archived: true }).eq('id', str(fd, 'id') ?? '').eq('archived', false).select('id');
    return error ?? (data?.length ? undefined : { message: 'This payment was already taken back.' });
  });
}
