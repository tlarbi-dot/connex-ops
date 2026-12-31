import Link from 'next/link';
import { createWaybills, saveWaybillCompany } from '@/app/actions';
import { AutoRefresh } from '@/components/AutoRefresh';
import { CheckAll } from '@/components/CheckAll';
import { Back, Field, Popover } from '@/components/form';
import { Icon } from '@/components/Icon';
import { SubmitButton } from '@/components/SubmitButton';
import { Table } from '@/components/Table';
import { Tabs } from '@/components/Tabs';
import { Empty, PageHead, Pair, Pill, one, type SP } from '@/components/ui';
import { WaybillButtons } from '@/components/WaybillButtons';
import { requireMe } from '@/lib/auth';
import { x } from '@/lib/cells';
import { every, loadFacts, loadSettings } from '@/lib/data';
import { count, fmtDate } from '@/lib/format';
import { canWork, isManager } from '@/lib/roles';
import { db } from '@/lib/supabase/server';
import { company, type Waybill } from '@/lib/waybill/parts';
import { WAYBILL_CLS } from './status';

export const metadata = { title: 'Waybill (CMR)' };
const SIZE = 100;
const VIEWS: { k: string; label: string; has: (w: Waybill) => boolean }[] = [
  { k: 'open', label: 'Not signed yet', has: (w) => w.status === 'Draft' || w.status === 'Printed' },
  { k: 'print', label: 'To print', has: (w) => w.status === 'Draft' },
  { k: 'out', label: 'Waiting for the signed copy', has: (w) => w.status === 'Printed' },
  { k: 'signed', label: 'Signed', has: (w) => w.status === 'Signed' },
  { k: 'all', label: 'All', has: () => true },
];

export default async function WaybillsPage(props: { searchParams: Promise<SP> }) {
  const sp = await props.searchParams, me = await requireMe();
  const [all, files, settings] = await Promise.all([
    every((a, b) => db().from('waybills').select('*').eq('archived', false).order('delivery_date', { ascending: false }).order('created_at', { ascending: false }).order('id').range(a, b)), loadFacts(), loadSettings()]);
  const view = VIEWS.find((v) => v.k === one(sp.view)) ?? VIEWS[0]!, q = (one(sp.q) ?? '').trim();
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const found = all.filter((w) => { const t = [w.waybill_no, w.job_ref, w.client, w.receiver, w.bl_no, w.declaration_no, w.container_no, w.container_no_2, w.truck_no, w.driver_name, w.transporter, w.delivery_address].join(' ').toLowerCase(); return words.every((x) => t.includes(x)); });
  const rows = found.filter(view.has), pages = Math.max(1, Math.ceil(rows.length / SIZE)), page = Math.min(pages, Math.max(1, Number(one(sp.page)) || 1));
  const shown = rows.slice((page - 1) * SIZE, page * SIZE);
  const write = canWork(me.profile.role, 'papers'), co = company(settings), manager = isManager(me.profile.role);
  const link = (o: Record<string, string>) => `/waybills?${new URLSearchParams(Object.entries({ view: view.k, q, ...o }).filter(([, v]) => v))}`;
  const make = write && (
    <Popover label={<><Icon name="plus" size={18} /> New waybill</>} title="New waybill" cls="btn acc">
      <form action={createWaybills} className="stack"><Back to="/waybills" />
        <label className="fld"><span>Shipment file<span className="late" title="Must be filled in"> *</span></span>
          <input name="file" list="waybill-files" required autoComplete="off" placeholder="File, register or BL number, or customer" />
          <span className="stamp">Type a few letters and choose the file</span></label>
        <datalist id="waybill-files">{files.map((s) => <option key={s.id} value={[s.file_ref, s.register_no, s.customer_name, s.bl_or_awb_no].filter(Boolean).join(' · ')} />)}</datalist>
        <Field label="How many?" name="how_many" type="number" min="1" step="1" hint="Empty = one for each truck and container that has none yet" />
        <p className="small muted">The file, the container, the truck and the last delivery to this customer fill it in. You only check it.</p>
        <SubmitButton className="btn acc">Make the waybill</SubmitButton></form>
    </Popover>);
  return (
    <>
      <AutoRefresh />
      <PageHead art="truck" title="Waybill (CMR)" sub="Proof of delivery for every truck. Booking a truck prepares its waybill by itself."
        actions={<><Pair of="store" on="/waybills" />{manager && <Popover label="Company numbers" cls="btn"><form action={saveWaybillCompany} className="stack"><Back to="/waybills" />
          <Field label="Company registration number" name="reg_no" defaultValue={co.reg_no} /><Field label="TIN / VAT number" name="tin" defaultValue={co.tin} />
          <Field label="Days to report shortage or damage in writing" name="claim_days" type="number" min="1" step="1" defaultValue={co.claim_days} required />
          <p className="small muted">These are printed on every waybill.</p><SubmitButton className="btn acc">Save</SubmitButton></form></Popover>}{make}</>} />
      <Tabs className="views" label="Views" open={view.k}>
        {VIEWS.map((v) => <Link key={v.k} href={link({ view: v.k })} className={v.k === view.k ? 'on' : ''}>{v.label}<span className="n">{found.filter(v.has).length}</span></Link>)}
      </Tabs>
      <form className="filters own" action="/waybills">
        <input type="hidden" name="view" value={view.k} />
        <label className="search"><Icon name="search" size={18} /><span className="sr">Search</span><input name="q" defaultValue={q} placeholder="Waybill, file, customer, BL, container, truck, driver" /></label>
        <button className="btn pri">Search</button>{q && <Link href={link({ q: '' })} className="btn">Clear</Link>}
      </form>
      <form className="card own" action="/waybill-pdf" target="_blank">
        {!shown.length ? <Empty icon={q ? 'search' : 'truck'}>{q ? 'No waybills match. Try another word or view.' : all.length ? 'Nothing here. Choose another view.' : 'No waybills yet. Book a truck on a file, or press New waybill.'}</Empty> : <>
          <Table excel="Waybills"><thead><tr><th><CheckAll /></th><th>Waybill and file</th><th>Receiver</th><th>Container</th><th>Truck and driver</th><th>Delivery</th><th>Status</th><th /></tr></thead>
            <tbody>{shown.map((w) => <tr key={w.id} className="hover">
              <td><input type="checkbox" name="ids" value={w.id} disabled={w.status === 'Cancelled'} aria-label={`Tick ${w.waybill_no}`} /></td>
              <td {...x(w.waybill_no, { File: w.job_ref, 'BL / AWB': w.bl_no, 'Bill of entry': w.declaration_no })}><Link href={`/waybills/${w.id}`} className="mono go">{w.waybill_no}</Link>
                <div className="xs"><Link href={`/shipments/${w.shipment_id}?tab=field`}>{w.job_ref}</Link></div></td>
              <td {...x(w.receiver, { 'Delivery address': w.delivery_address, 'Contact person': w.receiver_contact })}><div className="clip">{w.receiver ?? '—'}</div><div className="xs muted clip">{w.delivery_address}</div></td>
              <td className="mono small" {...x(w.container_no, { 'Container 2': w.container_no_2, Size: w.container_size })}>{w.container_no ?? '—'}<div className="xs muted">{w.container_size}</div></td>
              <td className="small" {...x(w.truck_no, { Driver: w.driver_name, 'Driver phone': w.driver_phone, Transporter: w.transporter })}>{w.truck_no ?? '—'}<div className="xs muted">{w.driver_name}</div></td>
              <td>{fmtDate(w.delivery_date)}</td>
              <td {...x(w.status)}><Pill cls={WAYBILL_CLS[w.status]}>{w.status}</Pill>{w.signed_doc_id && <div className="xs"><a href={`/files/${w.signed_doc_id}`} target="_blank" rel="noreferrer">Signed copy</a></div>}</td>
              <td>{w.status !== 'Cancelled' && <div className="actions-cell"><WaybillButtons ids={[w.id]} small name={w.waybill_no} /></div>}</td></tr>)}</tbody></Table>
          <div className="row between pad end">
            <div className="row"><span className="strong">Ticked waybills:</span><button className="btn pri" name="print" value="1">Print together</button><button className="btn" name="download" value="1">Download one PDF</button></div>
            <div className="row small muted">{count(rows.length, 'waybill')}{pages > 1 && <>{page > 1 && <Link className="btn sm" href={link({ page: String(page - 1) })}>Back</Link>}Page {page} of {pages}{page < pages && <Link className="btn sm" href={link({ page: String(page + 1) })}>Next</Link>}</>}</div>
          </div></>}
      </form>
    </>
  );
}
