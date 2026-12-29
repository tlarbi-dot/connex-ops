import Link from 'next/link';
import { requireMe } from '@/lib/auth';
import { db } from '@/lib/supabase/server';
import { canSeePrices, canWork } from '@/lib/roles';
import { every, loadOverview } from '@/lib/data';
import { createCustomer } from '@/app/actions';
import { PageHead, Empty, Pill } from '@/components/ui';
import { CustomerFields } from '../CustomerFields';
import { Table } from '@/components/Table';
import { x } from '@/lib/cells';
import { SubmitButton } from '@/components/SubmitButton';

export const metadata = { title: 'Customers' };

export default async function CustomersPage() {
  const { profile } = await requireMe();
  if (!canSeePrices(profile.role)) return <><PageHead art="customers" title="Customers" /><section className="card"><Empty icon="lock">The customer list is for the office. The customer of each file is shown on the file.</Empty></section></>;
  const [data, open] = await Promise.all([every((a, b) => db().from('customers').select('*').eq('archived', false).order('name').order('id').range(a, b)), loadOverview()]);
  return (
    <>
      <PageHead art="customers" title="Customers" sub={<>{data.length} on record</>} />
      <section className="card">{!data.length ? <Empty icon="clients">No customers yet.</Empty> : (
        <Table excel="Customers"><thead><tr><th>Customer</th><th>Contact</th><th>TIN</th><th className="r">Credit days</th><th>Risk</th><th className="r">Open files</th></tr></thead>
          <tbody>{data.map((c) => (
            <tr key={c.id} className="hover"><td {...x(c.name, { Prepayment: c.prepayment_required ? 'Required' : 'No' })}><Link href={`/customers/${c.id}`} className="go">{c.name}</Link>{c.prepayment_required && <div className="xs late">Prepayment required</div>}</td><td className="small" {...x(c.contact_person, { Phone: c.phone })}>{c.contact_person ?? '—'}<div className="xs muted">{c.phone}</div></td><td className="mono small">{c.tin ?? '—'}</td><td className="r">{c.credit_terms_days}</td><td><Pill v={c.risk_rating} /></td><td className="r">{open.filter((o) => o.customer_id === c.id).length}</td></tr>))}</tbody></Table>)}</section>
      {canWork(profile.role, 'customers') && <details className="card pad"><summary>Add a customer</summary>
        <form action={createCustomer} className="stack"><CustomerFields /><div><SubmitButton className="btn acc">Add customer</SubmitButton></div></form></details>}
    </>
  );
}
