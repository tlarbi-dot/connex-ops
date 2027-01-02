import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { requireMe } from '@/lib/auth';
import { db } from '@/lib/supabase/server';
import { fmtDate, money } from '@/lib/format';
import { updateCustomer, updateDisbursement } from '@/app/actions';
import { Back, Field } from '@/components/form';
import { billing } from '@/lib/billing';
import { PageHead, Empty, Pill, StageMini } from '@/components/ui';
import { RateCard } from './RateCard';
import { canPay, canSeePrices, canWork } from '@/lib/roles';
import { CustomerFields } from '../CustomerFields';
import { every, formDefaults, loadSettings, isId, ok, staffMap, LIMIT_REQUEST } from '@/lib/data';
import { LimitRequests } from '@/components/LimitRequests';
import { Table } from '@/components/Table';
import { xMoney } from '@/lib/cells';
import { SubmitButton } from '@/components/SubmitButton';

export const metadata = { title: 'Customer' };

export default async function CustomerPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  if (!isId(params.id)) notFound();
  const me = await requireMe();
  if (!canSeePrices(me.profile.role)) redirect('/customers');
  const sb = db();
  const [{ data: c }, files, settings, names, limits] = ok(await Promise.all([
    sb.from('customers').select('*').eq('id', params.id).maybeSingle(),
    every((a, b) => sb.from('shipments').select('id, file_ref, service_type, status, eta, margin, currency, fx_rate, cargo_description').eq('customer_id', params.id).eq('archived', false).order('created_at', { ascending: false }).order('id').range(a, b)),
    loadSettings(), staffMap(),
    sb.from('limit_requests').select(LIMIT_REQUEST).eq('customer_id', params.id).eq('kind', 'Credit terms').in('status', ['Waiting', 'Approved', 'Rejected']).order('created_at', { ascending: false }).limit(20),
  ]));
  if (!c) notFound();
  const terms = billing(settings);
  return (
    <>
      <PageHead art="customers" title={c.name} crumb={<Link href="/customers">Customers</Link>} sub={<span className="row"><Pill v={c.risk_rating}>{c.risk_rating} risk</Pill>{c.prepayment_required && <Pill cls="warn">Prepayment required</Pill>}</span>} />
      {!!limits.data?.length && <section className="card"><div className="sec-head"><h2>Credit days above a limit</h2><span className="pill mute">{limits.data.length}</span></div>
        <LimitRequests rows={limits.data} names={names} meId={me.profile.id} role={me.profile.role} settings={settings} back={`/customers/${c.id}`} excel={`Credit requests of ${c.name}`} where={false} /></section>}
      <section className="card"><div className="sec-head"><h2>Files</h2><span className="pill mute">{files.length}</span></div>
        {!files.length ? <Empty>No files yet.</Empty> : (
          <Table excel={`Files of ${c.name}`}><thead><tr><th>File</th><th>Cargo</th><th>Stage</th><th>ETA</th><th className="r">Margin</th></tr></thead>
            <tbody>{files.map((f) => <tr key={f.id} className="hover"><td><Link className="mono go" href={`/shipments/${f.id}`}>{f.file_ref}</Link></td><td className="wrap">{f.cargo_description ?? '—'}</td><td><StageMini status={f.status} /> <span className="small">{f.status}</span></td><td>{fmtDate(f.eta)}</td><td className="r" {...xMoney(f.margin, f.currency, f.fx_rate)}>{money(f.margin, f.currency)}</td></tr>)}</tbody></Table>)}</section>
      {canPay(me.profile.role) && <form action={updateDisbursement} className="card pad stack" id="disbursement"><input type="hidden" name="id" value={c.id} /><Back to={`/customers/${c.id}`} />
        <div><h2>Disbursement fee</h2><p className="small muted">Our fee for paying duty, shipping line and other outlay beforehand, as agreed with this customer. It comes on top of the outlay, with VAT.</p></div>
        <div className="row end"><Field label={`% of the outlay (${terms.min} to ${terms.max})`} name="disbursement_pct" type="number" min="0" defaultValue={c.disbursement_pct} hint="Empty: no fee agreed" /><SubmitButton className="btn pri">Save fee</SubmitButton></div></form>}
      {canPay(me.profile.role) && <RateCard id={c.id} card={c.rate_card} currency={formDefaults(settings).currency} />}
      {canWork(me.profile.role, 'customers') && <form action={updateCustomer} className="card pad stack"><input type="hidden" name="id" value={c.id} /><Back to={`/customers/${c.id}`} /><h2>Details</h2><CustomerFields c={c} /><div><SubmitButton className="btn pri">Save customer</SubmitButton></div></form>}
    </>
  );
}
