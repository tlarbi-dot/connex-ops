'use client';
import { fmtDate } from '@/lib/format';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { matchShipments, saveIntake, usualOfficer, type Answer, type Saved } from '@/app/intake-actions';
import { ENUMS } from '@/lib/constants';
import type { Json } from '@/lib/database.types';
import { combine, groupPapers, matchCustomer, nameScore, type CustomerName, type GroupData, type Paper } from '@/lib/intake/match';
import { closeReader, readPaper, unpack, type Dropped } from '@/lib/intake/read';
import { validContainer, type DocType } from '@/lib/intake/extract';
import { MAX_MB, sha256, uploadFile, type Uploaded } from '@/lib/upload';
import { DateBox } from '@/components/DateBox';
import { Table } from '@/components/Table';
import { Art } from '@/components/Art';
import { Icon } from '@/components/Icon';

type Opt = { value: string; label: string };
type Lead = Opt & { desk: string | null };
type Item = Paper & { file: File; sha: string; removed?: boolean };
interface Group {
  id: string; papers: string[]; answer: Answer | null; split: boolean;   // split = the employee said "no, this is a new file"
  customer: string; newCustomer: string; officer: string; lead?: string; service?: string; mode?: string;
  edits: Record<string, string>; boxes?: string; pay: boolean; state: 'open' | 'saving' | 'saved'; msg: string; saved?: Saved;
}

const FIELDS: [string, string, ('date' | 'number' | 'wide')?][] = [
  ['bl_or_awb_no', 'BL / AWB number'], ['shipping_line_or_airline', 'Shipping line / airline'], ['vessel_or_flight', 'Vessel / flight'], ['voyage', 'Voyage'],
  ['port_of_loading', 'Port of loading'], ['port_of_discharge', 'Port of discharge'], ['etd', 'ETD', 'date'], ['eta', 'ETA', 'date'], ['ata', 'Arrived (ATA)', 'date'],
  ['shipper', 'Shipper'], ['cargo_description', 'Cargo', 'wide'], ['packages', 'Packages', 'number'], ['weight_kg', 'Weight (kg)', 'number'], ['hs_codes', 'HS codes'], ['declaration_no', 'Declaration no.'],
  ['pre_alert_on', 'Pre-alert received', 'date'], ['permits_approved_on', 'Permits approved', 'date'], ['boe_submitted_on', 'BOE submitted', 'date'], ['boe_assessed_on', 'BOE assessed', 'date'], ['duty_paid_on', 'Duty paid', 'date'], ['cleared_on', 'Customs cleared', 'date'], ['delivered_at', 'Delivered', 'date'],
];
const ALWAYS = new Set(FIELDS.slice(0, 15).map(([k]) => k));
const same = (k: string, a: string, b: string) => (k === 'packages' || k === 'weight_kg' ? Number(a) === Number(b) : k === 'shipper' ? nameScore(a, b) === 1 : a.toUpperCase().replace(/[^A-Z0-9]/g, '') === b.toUpperCase().replace(/[^A-Z0-9]/g, ''));
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** All files in what was dropped, folders included. */
async function fromDrop(dt: DataTransfer): Promise<Dropped[]> {
  const entries = [...dt.items].map((i) => i.webkitGetAsEntry?.()).filter((e): e is FileSystemEntry => !!e);
  if (!entries.length) return [...dt.files].map((file) => ({ path: file.name, file }));
  const out: Dropped[] = [];
  const walk = async (e: FileSystemEntry, base: string): Promise<void> => {
    if (e.isFile) { const file = await new Promise<File>((ok, no) => (e as FileSystemFileEntry).file(ok, no)); out.push({ path: base + e.name, file }); return; }
    const r = (e as FileSystemDirectoryEntry).createReader();
    for (;;) { const part = await new Promise<FileSystemEntry[]>((ok, no) => r.readEntries(ok, no)); if (!part.length) break; for (const x of part) await walk(x, `${base}${e.name}/`); }
  };
  for (const e of entries) await walk(e, '');
  return out;
}
async function pool<T>(items: T[], n: number, run: (x: T, i: number) => Promise<void>) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (next < items.length) { const i = next++; await run(items[i]!, i); } }));
}

/** The desk lead chosen for a new file; until then the only lead of that desk, or the only possible one. */
function leadOf(g: Group, service: string, leads: Lead[]): string {
  if (g.lead !== undefined) return g.lead;
  const sv = g.service ?? service, desk = sv === 'Export' || sv === 'Transport' ? 'Export & Transport' : sv;
  const own = leads.filter((l) => l.desk === desk);
  return own.length === 1 ? own[0]!.value : leads.length === 1 ? leads[0]!.value : '';
}

export function Intake({ customers, staff, leads, me, fixed }: { customers: CustomerName[]; staff: Opt[]; leads: Lead[]; me: string; fixed?: { id: string; file_ref: string } }) {
  const [items, setItems] = useState<Record<string, Item>>({});
  const [groups, setGroups] = useState<Group[]>([]);
  const [work, setWork] = useState<{ text: string; done: number; all: number } | null>(null);
  const [note, setNote] = useState('');
  const [over, setOver] = useState(false);
  const uploads = useRef(new Map<string, Promise<Uploaded>>());
  const seq = useRef(0);
  const open = groups.filter((g) => g.state !== 'saved');

  useEffect(() => {
    if (!open.length && !work) return;
    const stop = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', stop);
    return () => window.removeEventListener('beforeunload', stop);
  }, [open.length, work]);

  const patch = useCallback((id: string, p: Partial<Group>) => setGroups((gs) => gs.map((g) => (g.id === id ? { ...g, ...p } : g))), []);

  /** Finds the file, the customer and the officer for freshly sorted papers. */
  const makeGroups = useCallback(async (lists: Item[][]): Promise<Group[]> => {
    const data = lists.map(combine);
    const answers = await matchShipments(lists.map((l, i) => ({
      refs: [data[i]!.found.file_ref?.value].filter((x): x is string => !!x), bl: data[i]!.found.bl_or_awb_no?.value, declaration: data[i]!.found.declaration_no?.value,
      containers: data[i]!.containers.map((c) => c.no), shas: l.map((p) => p.sha), fixed: fixed?.id,
    })));
    return Promise.all(lists.map(async (l, i) => {
      const d = data[i]!, a = answers[i]!, name = owner(d);
      const hit = [name, d.found.consignee?.value, d.found.notify?.value].map((n) => matchCustomer(n, customers)).find((x) => x) ?? null;
      const customer = a.match?.customer_id ?? hit?.id ?? '';
      const officer = a.match ? a.match.officer ?? '' : (customer && await usualOfficer(customer).catch(() => null)) || me;
      return { id: `g${++seq.current}`, papers: l.map((p) => p.id), answer: a, split: false, customer, newCustomer: customer ? '' : name ?? '', officer, edits: {}, pay: false, state: 'open' as const, msg: '' };
    }));
  }, [customers, fixed, me]);

  async function take(dropped: Dropped[]) {
    if (!dropped.length || work) return;
    setNote(''); setWork({ text: 'Opening the folder', done: 0, all: 0 });
    try {
      const files = await unpack(dropped);
      if (files.length > 300) { setNote(`That is ${files.length} papers. Drop at most 300 at a time.`); return; }
      const known = new Set(Object.values(items).map((i) => i.sha));
      const fresh: Item[] = [];
      let twice = 0, done = 0;
      setWork({ text: 'Reading', done, all: files.length });
      await pool(files, 3, async (d, i) => {
        const sha = await sha256(d.file);
        if (known.has(sha)) twice++;
        else { known.add(sha); fresh.push({ id: `p${++seq.current}-${i}`, path: d.path, name: d.path.split('/').pop()!, file: d.file, sha, ...await readPaper(d) }); }
        setWork({ text: 'Reading', done: ++done, all: files.length });
      });
      await closeReader();
      if (twice) setNote(`${plural(twice, 'paper')} appeared more than once and ${twice === 1 ? 'was' : 'were'} taken once.`);
      if (!fresh.length) { if (!twice) setNote('There were no files in there.'); return; }
      fresh.sort((a, b) => a.path.localeCompare(b.path));
      setWork({ text: 'Looking for the shipment files', done: 0, all: 0 });
      const made = await makeGroups(fixed ? [fresh] : (groupPapers(fresh) as Item[][]));
      setItems((x) => ({ ...x, ...Object.fromEntries(fresh.map((f) => [f.id, f])) }));
      setGroups((g) => [...g, ...made]);
    } catch (e) { setNote(/Database|fetch|network/i.test((e as Error).message) ? 'The system could not be reached. Check the internet connection and drop the folder again.' : 'Something went wrong while reading. Drop the folder again.'); }
    finally { setWork(null); }
  }

  async function move(paper: string, from: string, to: string) {
    const src = groups.find((g) => g.id === from)!;
    if (to === 'remove') { setGroups((gs) => gs.flatMap((g) => (g.id !== from ? [g] : g.papers.length > 1 ? [{ ...g, papers: g.papers.filter((p) => p !== paper) }] : []))); return; }
    if (to === 'new') { if (src.papers.length < 2) return; const [g] = await makeGroups([[items[paper]!]]); setGroups((gs) => [...gs.map((x) => (x.id === from ? { ...x, papers: x.papers.filter((p) => p !== paper) } : x)), g!]); return; }
    setGroups((gs) => gs.map((g) => (g.id === from ? { ...g, papers: g.papers.filter((p) => p !== paper) } : g.id === to ? { ...g, papers: [...g.papers, paper] } : g)).filter((g) => g.papers.length));
  }
  const setType = (id: string, type: DocType) => setItems((x) => ({ ...x, [id]: { ...x[id]!, type, sure: true } }));

  async function save(g: Group): Promise<void> {
    const v = view(g, items);
    const bad = problem(g, v, leads);
    if (bad) { patch(g.id, { msg: bad }); return; }
    patch(g.id, { state: 'saving', msg: 'Uploading the papers…' });
    try {
      const match = v.match;
      const docs = v.papers.filter((p) => p.file.size <= MAX_MB * 1048576);
      const refs: (Uploaded | null)[] = [];
      await pool(docs, 3, async (p, i) => {
        if (match && g.answer?.onFile[p.sha]?.id === match.id) { refs[i] = null; return; }        // already on this file
        let up = uploads.current.get(p.id);
        if (!up) { up = uploadFile(p.file, 'intake', p.sha); uploads.current.set(p.id, up); up.catch(() => uploads.current.delete(p.id)); }
        refs[i] = await up;
      });
      patch(g.id, { msg: 'Saving…' });
      const file: Record<string, string> = {};
      for (const [k] of FIELDS) { const now = v.value(k); if (now && !(match && match.values[k] !== undefined && same(k, match.values[k]!, now))) file[k] = now; }
      if (!match || !match.values.mode) file.mode = g.mode ?? v.data.mode;
      if (g.officer && g.officer !== match?.officer) file.assigned_officer_id = g.officer;
      if (!match) file.desk_lead_id = leadOf(g, v.data.service, leads);
      const name = owner(v.data);
      const r = await saveIntake({
        shipment_id: match?.id, customer_id: match ? undefined : g.customer || undefined, new_customer: match || g.customer ? undefined : g.newCustomer.trim(), alias: name, service_type: g.service ?? v.data.service, file,
        containers: v.boxes.map((no) => { const c = v.data.containers.find((x) => x.no === no); return { container_no: no, size_type: c?.size ?? null, seal_no: c?.seal ?? null }; }),
        documents: docs.map((p, i) => ({ doc_type: p.type, file_path: refs[i]?.path ?? null, file_name: p.name, file_size: p.file.size, sha256: p.sha, extracted: { ...p.fields, containers: p.containers } as unknown as Json })),
        payment: g.pay && v.data.duty ? { payee: 'Ghana Revenue Authority, Customs', payee_type: 'Customs', amount: v.data.duty.amount, currency: v.data.duty.currency, document: Math.max(0, docs.findIndex((p) => p.id === v.data.duty!.paper)), consequence: 'The cargo cannot be released' } : undefined,
      });
      if (r.error) patch(g.id, { state: 'open', msg: r.error });
      else patch(g.id, { state: 'saved', msg: '', saved: r.saved });
    } catch (e) { patch(g.id, { state: 'open', msg: (e as Error).message || 'Not saved. Try again.' }); }
  }
  async function saveAll() { for (const g of groups) if (g.state === 'open') await save(g); }

  return (
    <>
      <section className={`drop ${over ? 'over' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); if (work) return; fromDrop(e.dataTransfer).then(take).catch(() => setNote('That folder could not be opened. Try “Choose a folder”.')); }}>
        <Art name="folder" size={120} />
        {work ? <div className="stack drop-work" role="status"><b>{work.text}{work.all ? ` ${work.done} of ${work.all}` : ''}…</b><span className="bar"><span style={{ width: `${work.all ? (work.done / work.all) * 100 : 8}%` }} /></span><span className="xs muted">Scans take a few seconds a page. Keep this page open.</span></div> : <>
          <h2>Drop a folder here</h2>
          <span className="small muted">PDF, scans, photos, Word, Excel, emails (.eml) and zip files, up to {MAX_MB} MB each. One folder per shipment works best, but mixed papers are sorted too.</span>
          <div className="row"><label className="btn acc">Choose a folder<input type="file" className="sr" data-pick="folder" ref={(el) => { el?.setAttribute('webkitdirectory', ''); }} multiple onChange={(e) => { const l = [...(e.target.files ?? [])].map((file) => ({ path: file.webkitRelativePath || file.name, file })); e.target.value = ''; take(l); }} /></label>
            <label className="btn">Choose files<input type="file" className="sr" data-pick="files" multiple onChange={(e) => { const l = [...(e.target.files ?? [])].map((file) => ({ path: file.name, file })); e.target.value = ''; take(l); }} /></label></div>
        </>}
      </section>
      <p className="small muted">The papers are read on your own computer and kept only in your company’s private store.</p>
      {note && <div className="callout orange" role="status">{note}</div>}
      {open.length > 1 && <div className="row between"><b>{plural(open.length, 'shipment')} to check</b><button type="button" className="btn acc" onClick={saveAll} disabled={open.some((g) => g.state === 'saving')}>Save all {open.length}</button></div>}
      {groups.map((g, i) => <Card key={g.id} n={i + 1} g={g} items={items} others={groups.filter((x) => x.id !== g.id && x.state === 'open')} customers={customers} staff={staff} leads={leads} fixed={!!fixed} patch={patch} move={move} setType={setType} save={save} groups={groups} />)}
    </>
  );
}

/** The company the file is for: who receives an import, who sends an export. */
const owner = (d: GroupData) => (d.service === 'Export' ? d.found.shipper : d.found.consignee ?? d.found.notify)?.value;

function view(g: Group, items: Record<string, Item>) {
  const papers = g.papers.map((p) => items[p]!), data = combine(papers);
  const match = g.split ? null : g.answer?.match ?? null;
  const today = new Date().toISOString().slice(0, 10);
  const value = (k: string) => g.edits[k] ?? match?.values[k] ?? data.found[k]?.value ?? (k === 'pre_alert_on' && !match ? today : '');
  const text = g.boxes ?? [...new Set([...(match?.containers ?? []), ...data.containers.map((c) => c.no)])].join('\n');
  const boxes = [...new Set(text.toUpperCase().split(/[\s,;]+/).filter(Boolean))];
  return { papers, data, match, value, text, boxes };
}
function problem(g: Group, v: ReturnType<typeof view>, leads: Lead[]): string {
  if (!v.match && !g.customer && !g.newCustomer.trim()) return 'Choose the customer first.';
  if (!v.match && !g.officer) return 'Choose the officer who handles this file.';
  if (!v.match && !leadOf(g, v.data.service, leads)) return 'Choose the desk lead who supervises this file.';
  const bad = v.boxes.find((b) => !/^[A-Z]{4}\d{7}$/.test(b));
  if (bad) return `“${bad}” is not a container number: 4 letters and 7 digits.`;
  return '';
}

function Card({ n, g, items, others, groups, customers, staff, leads, fixed, patch, move, setType, save }: {
  n: number; g: Group; items: Record<string, Item>; others: Group[]; groups: Group[]; customers: CustomerName[]; staff: Opt[]; leads: Lead[]; fixed: boolean;
  patch: (id: string, p: Partial<Group>) => void; move: (paper: string, from: string, to: string) => void; setType: (id: string, t: DocType) => void; save: (g: Group) => void;
}) {
  const v = useMemo(() => view(g, items), [g, items]);
  const { data, match } = v;
  const title = data.found.bl_or_awb_no?.value ?? data.found.declaration_no?.value ?? v.papers[0]?.path.split('/').slice(-2, -1)[0] ?? 'Papers without a number';
  if (g.state === 'saved' && g.saved) return (
    <section className="card pad row between" data-group={n} data-state="saved"><div className="row"><Icon name="done" color="var(--ok)" /><span><b><Link href={`/shipments/${g.saved.id}`} className="mono">{g.saved.file_ref}</Link></b> {match ? 'updated' : 'opened'}: {plural(g.saved.documents, 'paper')} filed{g.saved.already_there ? `, ${g.saved.already_there} already there` : ''}{g.saved.containers ? `, ${plural(g.saved.containers, 'container')}` : ''}{g.saved.payment ? ', draft duty payment ready to submit' : ''}.</span></div>
      <div className="row"><Link className="btn sm" href={`/shipments/${g.saved.id}?tab=documents`}>Papers</Link><Link className="btn sm pri" href={`/shipments/${g.saved.id}`}>Open file</Link></div></section>);
  const clash = match && data.found.bl_or_awb_no && match.values.bl_or_awb_no && !same('bl_or_awb_no', match.values.bl_or_awb_no, data.found.bl_or_awb_no.value);
  const badBoxes = v.boxes.filter((b) => /^[A-Z]{4}\d{7}$/.test(b) && !validContainer(b));
  const guess = !match && g.customer && !matchCustomer(owner(data), customers)?.sure;
  const busy = g.state === 'saving';
  const shown = FIELDS.filter(([k]) => ALWAYS.has(k) || data.found[k] || g.edits[k] !== undefined || (k === 'pre_alert_on' && !match));
  return (
    <section className="card" data-group={n} data-state={g.state}>
      <div className="sec-head"><div className="row"><h2 className="mono">{title}</h2>
        {match ? <span className="pill info">Goes into {match.file_ref} · {match.customer}</span> : <span className="pill ok">New file</span>}{match && <span className="xs muted">{match.how} · {match.status}</span>}</div>
        {!fixed && g.answer?.match && <button type="button" className="btn sm" disabled={busy} onClick={() => patch(g.id, { split: !g.split, edits: {}, boxes: undefined })}>{g.split ? `Use ${g.answer.match.file_ref} after all` : 'No, open a new file'}</button>}</div>
      <fieldset disabled={busy} className="pad stack lg">
        {clash && <div className="callout orange">These papers show {data.found.bl_or_awb_no!.value}, but {match!.file_ref} has {match!.values.bl_or_awb_no}. Check that they belong to this file.</div>}
        <Table excel={false}><thead><tr><th>Paper</th><th>What it is</th><th>Belongs to</th></tr></thead><tbody>{v.papers.map((p) => { const there = g.answer?.onFile[p.sha]; return (
          <tr key={p.id}><td className="wrap"><Preview file={p.file} name={p.name} />{p.path !== p.name && <div className="xs muted">{p.path}</div>}
            {there && <div className="xs late">{there.id === match?.id ? 'Already on this file, will not be added again' : `Also on ${there.file_ref}`}</div>}{p.note && <div className="xs caution">{p.note}</div>}{p.file.size > MAX_MB * 1048576 && <div className="xs late">Over {MAX_MB} MB: it is read but cannot be stored. Save it smaller and add it later.</div>}</td>
            <td><select className="input" aria-label={`Type of ${p.name}`} value={p.type} onChange={(e) => setType(p.id, e.target.value as DocType)}>{ENUMS.docType.map((t) => <option key={t}>{t}</option>)}</select>{!p.sure && <span className="xs caution">Not sure, please check</span>}</td>
            <td><select className="input" aria-label={`Move ${p.name}`} value="" onChange={(e) => e.target.value && move(p.id, g.id, e.target.value)}><option value="">This shipment</option>{others.map((o) => { const k = groups.indexOf(o) + 1, d = combine(o.papers.map((x) => items[x]!)); return <option key={o.id} value={o.id}>Shipment {k}: {d.found.bl_or_awb_no?.value ?? items[o.papers[0]!]!.name}</option>; })}{!fixed && v.papers.length > 1 && <option value="new">A separate shipment</option>}<option value="remove">Leave it out</option></select></td></tr>); })}</tbody></Table>

        <div className="form-grid">
          {!match && <label className="fld">Customer<select value={g.customer} onChange={async (e) => { const c = e.target.value; patch(g.id, { customer: c, msg: '' }); const o = c ? await usualOfficer(c).catch(() => null) : null; if (o) patch(g.id, { officer: o }); }}><option value="">New customer…</option>{customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>{guess && <span className="xs late">Papers say “{owner(data) ?? 'nothing'}”. Check the customer.</span>}</label>}
          {!match && !g.customer && <label className="fld">New customer’s name<input value={g.newCustomer} onChange={(e) => patch(g.id, { newCustomer: e.target.value, msg: '' })} /></label>}
          {!match && <label className="fld">Service<select value={g.service ?? data.service} onChange={(e) => patch(g.id, { service: e.target.value })}>{ENUMS.service.map((s) => <option key={s}>{s}</option>)}</select></label>}
          {!match && <label className="fld">Mode<select value={g.mode ?? data.mode} onChange={(e) => patch(g.id, { mode: e.target.value })}>{ENUMS.mode.map((s) => <option key={s}>{s}</option>)}</select></label>}
          <label className="fld">Officer<select value={g.officer} onChange={(e) => patch(g.id, { officer: e.target.value })}><option value="">{match ? 'Nobody yet' : 'Choose…'}</option>{staff.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</select></label>
          {!match && <label className="fld">Desk lead<select value={leadOf(g, data.service, leads)} onChange={(e) => patch(g.id, { lead: e.target.value, msg: '' })}><option value="">Choose…</option>{leads.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</select></label>}
        </div>
        <div className="form-grid">
          {shown.map(([k, label, kind]) => {
            const was = match?.values[k], read = data.found[k], differs = was !== undefined && read && !same(k, was, read.value) && v.value(k) !== read.value;
            return <label key={k} className={`fld ${kind === 'wide' ? 'two-wide' : ''}`}>{label}
              {kind === 'date' ? <DateBox data-field={k} defaultValue={v.value(k)} onIso={(d) => { if (d !== v.value(k)) patch(g.id, { edits: { ...g.edits, [k]: d } }); }} className={read && was === undefined && g.edits[k] === undefined ? 'from-paper' : undefined} />
                : <input data-field={k} type="text" inputMode={kind === 'number' ? 'decimal' : undefined} value={v.value(k)} onChange={(e) => patch(g.id, { edits: { ...g.edits, [k]: e.target.value } })} className={read && was === undefined && g.edits[k] === undefined ? 'from-paper' : undefined} />}
              {differs ? <span className="xs late">{read.from} says {kind === 'date' ? fmtDate(read.value) : read.value} <button type="button" className="linkish" onClick={() => patch(g.id, { edits: { ...g.edits, [k]: read.value } })}>Use it</button></span> : was !== undefined ? <span className="stamp">On file</span> : read ? <span className="stamp">From {read.from}</span> : null}</label>;
          })}
          <label className="fld">Containers<textarea data-field="containers" className="mono" value={v.text} rows={Math.min(8, Math.max(2, v.boxes.length))} onChange={(e) => patch(g.id, { boxes: e.target.value })} />{badBoxes.length > 0 ? <span className="xs late">Check digit wrong: {badBoxes.join(', ')}</span> : v.boxes.length > 0 && <span className="stamp">{plural(v.boxes.length, 'container')}{data.containers.some((c) => c.size) && `, ${[...new Set(data.containers.map((c) => c.size).filter(Boolean))].join(', ')}`}</span>}</label>
        </div>
        {data.duty && <label className="fld tick"><input type="checkbox" checked={g.pay} onChange={(e) => patch(g.id, { pay: e.target.checked })} /><span>Prepare a draft payment request to Customs for <b>{data.duty.currency} {data.duty.amount.toLocaleString('en-GB', { minimumFractionDigits: 2 })}</b> (nobody is asked to pay until it is submitted)</span></label>}
        <div className="row save-bar"><button type="button" className="btn acc" onClick={() => save(g)}>{busy ? g.msg : match ? `Save into ${match.file_ref}` : 'Open the file and save'}</button>{!busy && g.msg && <span className="late" role="alert">{g.msg}</span>}</div>
      </fieldset>
    </section>
  );
}

/** Opens the paper itself, so the employee can compare. Only kinds the browser can show safely. */
function Preview({ file, name }: { file: File; name: string }) {
  if (!/^(application\/pdf|image\/(png|jpeg|webp))$/.test(file.type)) return <b>{name}</b>;
  return <button type="button" className="linkish strong" onClick={() => { const u = URL.createObjectURL(file); window.open(u, '_blank', 'noopener'); setTimeout(() => URL.revokeObjectURL(u), 60_000); }}>{name}</button>;
}
