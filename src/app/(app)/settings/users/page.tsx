import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { requireMe } from '@/lib/auth';
import { db } from '@/lib/supabase/server';
import { canSetLimits, isManager } from '@/lib/roles';
import { ENUMS } from '@/lib/constants';
import { createStaff, resetStaffPassword, updateStaff } from '@/app/actions';
import { requireCodes, resetCode } from '@/app/code-actions';
import { Back, Check, Field, Popover, Select } from '@/components/form';
import { PageHead, Person, Pill, type SP } from '@/components/ui';
import { Table } from '@/components/Table';
import { x } from '@/lib/cells';
import { SubmitButton } from '@/components/SubmitButton';

export const metadata = { title: 'Staff & logins' };

export default async function StaffPage(props: { searchParams: Promise<SP> }) {
  const searchParams = await props.searchParams;
  const me = await requireMe();
  if (!isManager(me.profile.role)) redirect('/dashboard');
  const sb = db();
  const [{ data }, { data: codes }, { data: rule }] = await Promise.all([
    sb.from('profiles').select('*').eq('archived', false).order('full_name'), sb.rpc('sign_in_codes'),
    sb.from('settings').select('value').eq('key', 'access.sign_in_code').maybeSingle()]);
  const coded = new Set(codes ?? []), everyone = Boolean((rule?.value as { everyone?: boolean } | null)?.everyone);
  const logins = (data ?? []).filter((p) => p.active && p.user_id), ready = logins.filter((p) => coded.has(p.id)).length;
  const people = (data ?? []).map((p) => ({ value: p.id, label: p.full_name }));
  const names = new Map(people.map((p) => [p.value, p.label]));
  let pw: { email: string; pw: string } | null = null;
  try { pw = searchParams.ok ? JSON.parse((await cookies()).get('new_pw')?.value ?? 'null') : null; } catch { /* ignore */ }
  return (
    <>
      <PageHead art="users" title="Staff and logins" sub={<>Role decides what a person may approve. Turn off “Can sign in” when someone leaves.</>} />
      {pw && <div className="callout green"><span>One-time password for <b>{pw.email}</b>: <code className="mono">{pw.pw}</code><br />Give it to them in person or by phone. It disappears from this page in 5 minutes, and they are asked to choose their own.</span></div>}
      <form action={requireCodes} className="card pad stack"><div className="row between"><h2>Sign-in code from the phone</h2><Pill cls={everyone ? 'ok' : 'mute'}>{everyone ? 'Needed by everyone' : 'Optional'}</Pill></div>
        <p className="small muted">After the password, a code from an app on the phone. {ready} of {logins.length} people with a login have connected a phone.{everyone ? ' The others connect it at their next click.' : ''}</p>
        {canSetLimits(me.profile.role) && <><Check label="Everyone must use a code" name="everyone" defaultChecked={everyone} /><div><SubmitButton className="btn pri">Save</SubmitButton></div></>}</form>
      <section className="card"><Table excel="Staff">
        <thead><tr><th>Name</th><th>Email</th><th>Role and desk</th><th>Line manager</th><th>Access</th><th /></tr></thead>
        <tbody>{(data ?? []).map((p) => (
          <tr key={p.id}><td><Person name={p.full_name} /></td><td className="small" {...x(p.email, { Phone: p.phone })}>{p.email ?? '—'}<div className="xs muted">{p.phone}</div></td><td {...x(p.role, { Desk: p.desk })}>{p.role}<div className="xs muted">{p.desk}</div></td><td>{names.get(p.line_manager_id ?? '') ?? '—'}</td>
            <td>{!p.active ? <Pill cls="bad">Off</Pill> : p.user_id ? <Pill cls="ok">Can sign in</Pill> : <Pill cls="mute">No login yet</Pill>}{p.active && p.user_id && <div className="xs muted">{coded.has(p.id) ? 'Phone connected' : 'No phone yet'}</div>}</td>
            <td><div className="actions-cell">
              <Popover label="Edit"><form action={updateStaff} className="stack"><input type="hidden" name="id" value={p.id} /><Back to="/settings/users" />
                <Field label="Full name" name="full_name" defaultValue={p.full_name} required /><Field label="Phone" name="phone" type="tel" defaultValue={p.phone} />
                {!p.user_id && <Field label="Work email" name="email" type="email" defaultValue={p.email} hint="Needed before you can create a login" />}
                <Select label="Role" name="role" options={ENUMS.role} defaultValue={p.role} /><Select label="Desk" name="desk" options={ENUMS.desk} defaultValue={p.desk} blank="—" />
                <Select label="Line manager" name="line_manager_id" options={people.filter((x) => x.value !== p.id)} defaultValue={p.line_manager_id} blank="—" /><Check label="Can sign in" name="active" defaultChecked={p.active} /><SubmitButton className="btn pri">Save</SubmitButton></form></Popover>
              {coded.has(p.id) && p.id !== me.profile.id && <Popover label="Reset code"><form action={resetCode} className="stack"><input type="hidden" name="id" value={p.id} /><p className="small">For a lost or new phone. {p.full_name} is signed out everywhere and connects the new phone at the next sign-in. Make sure it is really them who asked: call them.</p><SubmitButton className="btn acc">Reset code</SubmitButton></form></Popover>}
              {p.email && <Popover label={p.user_id ? 'New password' : 'Create login'}><form action={resetStaffPassword} className="stack"><input type="hidden" name="id" value={p.id} /><p className="small">Creates a one-time password for {p.email}.{p.user_id ? ' Their old password stops working.' : ''}</p><SubmitButton className="btn acc">Create password</SubmitButton></form></Popover>}
            </div></td></tr>))}</tbody></Table></section>
      <form action={createStaff} className="card pad stack"><h2>Add a person</h2><div className="form-grid">
        <Field label="Full name" name="full_name" required /><Field label="Work email" name="email" type="email" required /><Field label="Phone" name="phone" type="tel" />
        <Select label="Role" name="role" options={ENUMS.role} defaultValue="Officer" /><Select label="Desk" name="desk" options={ENUMS.desk} blank="—" /><Select label="Line manager" name="line_manager_id" options={people} blank="—" /></div>
        <div><SubmitButton className="btn acc">Add and create login</SubmitButton></div></form>
    </>
  );
}
