import Link from 'next/link';
import { requireMe } from '@/lib/auth';
import { db } from '@/lib/supabase/server';
import { every, latest, ok, loadCustomers, loadRefs, staffMap } from '@/lib/data';
import { ENUMS } from '@/lib/constants';
import { fmtDateTime } from '@/lib/format';
import { addMovement } from '@/app/actions';
import { Back, Field, Popover, Select } from '@/components/form';
import { FileField } from '@/components/FileField';
import { PageHead, Pair, Empty, one, type SP } from '@/components/ui';
import { canWork } from '@/lib/roles';
import { Table } from '@/components/Table';
import { x } from '@/lib/cells';
import { SubmitButton } from '@/components/SubmitButton';

export const metadata = { title: 'Warehouse' };

export default async function WarehousePage(props: { searchParams: Promise<SP> }) {
  const full = one((await props.searchParams).all) === '1';
  const { profile } = await requireMe();
  const sb = db();
  const [stock, moves, files, customers, names] = ok(await Promise.all([
    every((a, b) => sb.from('warehouse_stock').select('*').order('customer_name').order('item_key').order('unit').range(a, b)),
    latest(100, full, (a, b) => sb.from('warehouse_movements').select('*').eq('archived', false).order('moved_at', { ascending: false }).order('id').range(a, b)),
    loadRefs(true), loadCustomers(), staffMap(),
  ]));
  const cname = new Map(customers.map((c) => [c.id, c.name]));
  return (
    <>
      <PageHead art="warehouse" title="Warehouse" sub="Stock is worked out from receipts, dispatches and adjustments."
        actions={<><Pair of="store" on="/warehouse" />{canWork(profile.role, 'field') && <Popover label="Record a movement" cls="btn acc"><form action={addMovement} className="stack"><Back to="/warehouse" />
          <Select label="Movement" name="movement_type" options={ENUMS.movement} defaultValue="Receipt" /><Select label="Customer" name="customer_id" options={customers.map((c) => ({ value: c.id, label: c.name }))} blank="Choose…" required />
          <Select label="File" name="shipment_id" options={files.map((f) => ({ value: f.id, label: f.file_ref }))} blank="None" /><Field label="Item" name="item" required />
          <Field label="Quantity" name="quantity" type="number" required hint="Use a minus only for adjustments" /><Field label="Unit" name="unit" defaultValue="pcs" /><Field label="Location" name="location" /><Field label="Condition" name="condition_notes" />
          <FileField label="Photo" name="photo" accept="image/*" /><SubmitButton className="btn acc">Save</SubmitButton></form></Popover>}</>} />
      <section className="card"><div className="sec-head"><h2>Stock on hand</h2></div>
        {stock.length === 0 ? <Empty icon="warehouse">The warehouse is empty. Record a receipt when goods come in, and the stock is counted here.</Empty> : <Table excel="Stock on hand"><thead><tr><th>Item</th><th>Customer</th><th className="r">On hand</th><th>Location</th><th>Last movement</th></tr></thead>
          <tbody>{stock.map((s) => <tr key={`${s.customer_id}|${s.item_key}|${s.unit}`}><td><b>{s.item}</b></td><td>{s.customer_name}</td><td className={`r ${Number(s.quantity) < 0 ? 'late' : ''}`} {...x(Number(s.quantity), { Unit: s.unit })}>{Number(s.quantity).toLocaleString('en-GB')} {s.unit}</td><td>{s.locations ?? '—'}</td><td>{fmtDateTime(s.last_moved_at)}</td></tr>)}</tbody></Table>}</section>
      <section className="card"><div className="sec-head"><h2>Movements</h2><span className="small muted">{full ? `All ${moves.length}` : <>The latest 100{moves.length === 100 && <> · <Link href="/warehouse?all=1">Show all</Link></>}</>}</span></div>
        <Table excel="Warehouse movements"><thead><tr><th>When</th><th>Movement</th><th>Customer</th><th>Item</th><th className="r">Quantity</th><th>Condition</th><th>By</th></tr></thead>
          <tbody>{moves.map((m) => <tr key={m.id}><td className="small">{fmtDateTime(m.moved_at)}</td><td>{m.movement_type}</td><td>{cname.get(m.customer_id)}</td><td>{m.item}</td><td className="r" {...x(m.movement_type === 'Dispatch' ? -m.quantity : m.quantity, { Unit: m.unit })}>{m.movement_type === 'Dispatch' ? '−' : ''}{m.quantity.toLocaleString('en-GB')} {m.unit}</td><td className="wrap small">{m.condition_notes ?? '—'}</td><td className="small">{names.get(m.handled_by ?? '') ?? '—'}</td></tr>)}</tbody></Table></section>
    </>
  );
}
