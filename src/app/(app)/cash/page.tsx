import Link from 'next/link';
import { one, type SP } from '@/components/ui';
import { requireMe } from '@/lib/auth';
import { db } from '@/lib/supabase/server';
import { every, latest, cashStatus, loadRefs, noPrices, ok, loadSettings, staffMap } from '@/lib/data';
import { fmtDateTime, money, relTime } from '@/lib/format';
import { CashActions } from '@/components/MoneyActions';
import { PageHead, Pair, Empty, Pill } from '@/components/ui';
import { Table } from '@/components/Table';
import { x } from '@/lib/cells';

export const metadata = { title: 'Cash advances' };

export default async function CashPage(props: { searchParams: Promise<SP> }) {
  const full = one((await props.searchParams).all) === '1';
  const me = await requireMe();
  const cols = '*, shipments(file_ref)', clerk = await noPrices();
  // A Field Clerk reads the file numbers from the list without prices.
  const refs = new Map(clerk ? (await loadRefs()).map((f) => [f.id, f.file_ref]) : []);
  const [running, retired, settings, names] = ok(await Promise.all([
    every((a, b) => db().from('cash_advances').select(cols).eq('archived', false).neq('status', 'Retired').order('created_at', { ascending: false }).order('id').range(a, b)),
    latest(200, full, (a, b) => db().from('cash_advances').select(cols).eq('archived', false).eq('status', 'Retired').order('created_at', { ascending: false }).order('id').range(a, b)),
    loadSettings(), staffMap(),
  ]));
  const order = { Overdue: 0, Requested: 1, Issued: 2, Retired: 3 };
  const rows = [...running, ...retired].map((c) => ({ ...c, status: cashStatus(c) })).sort((a, b) => order[a.status] - order[b.status]);
  const out = rows.filter((c) => c.status === 'Issued' || c.status === 'Overdue');
  return (
    <>
      <PageHead art="coins" title="Cash advances" sub={<>{money(out.reduce((a, c) => a + c.amount, 0))} {clerk ? 'with you now' : 'with officers now'}. Advances must be retired within {String(settings['cash_advance_retire_hours'] ?? 48)} hours, with receipts. No new advance while one is overdue. Request one from the shipment file.</>} actions={!clerk && <Pair of="money" on="/cash" />} />
      <section className="card">{rows.length === 0 ? <Empty icon="cash">No cash advances yet.</Empty> : (
        <><Table excel="Cash advances">
          <thead><tr><th>Status</th><th>Officer</th><th>File</th><th>Purpose</th><th className="r">Amount</th><th>Issued</th><th>Retire by</th><th className="r">Spent / returned</th><th /></tr></thead>
          <tbody>{rows.map((c) => (
            <tr key={c.id}><td><Pill v={c.status} /></td><td>{names.get(c.officer_id)}</td><td><Link className="mono" href={`/shipments/${c.shipment_id}?tab=money`}>{c.shipments?.file_ref ?? refs.get(c.shipment_id)}</Link></td><td className="wrap">{c.purpose}</td>
              <td className="r" {...x(c.amount)}>{money(c.amount)}</td><td className="small">{fmtDateTime(c.issued_at)}</td><td className={`small ${c.status === 'Overdue' ? 'late' : ''}`} {...x(c.retire_due)}>{c.retire_due && c.status !== 'Retired' ? relTime(c.retire_due) : '—'}</td>
              <td className="r" {...x(c.amount_spent, { Returned: c.balance_returned })}>{c.amount_spent != null ? `${money(c.amount_spent)} / ${money(c.balance_returned)}` : '—'}</td>
              <td><CashActions c={c} meId={me.profile.id} role={me.profile.role} settings={settings} back="/cash" /></td></tr>))}</tbody>
        </Table>{!full && retired.length === 200 && <p className="small pad">Retired advances: the latest 200. <Link href="/cash?all=1">Show all</Link></p>}</>)}</section>
    </>
  );
}
