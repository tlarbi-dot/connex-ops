import { requireMe } from '@/lib/auth';
import { changePassword, updateMyProfile } from '@/app/actions';
import { Field } from '@/components/form';
import { PageHead } from '@/components/ui';
import { SubmitButton } from '@/components/SubmitButton';

export const metadata = { title: 'Account' };

export default async function AccountPage() {
  const me = await requireMe();
  const p = me.profile;
  return (
    <>
      <PageHead art="profile" title="Your account" sub={<>{me.email} · {p.role}{p.desk ? ` · ${p.desk}` : ''}</>} />
      <div className="grid-2">
        <form action={updateMyProfile} className="card pad stack own">
          <h2>Your details</h2>
          <div className="form-grid">
            <Field label="Full name" name="full_name" defaultValue={p.full_name} required />
            <Field label="Phone" name="phone" type="tel" defaultValue={p.phone} />
          </div>
          <p className="small muted">Your role, desk and email are set by the Operations Manager.</p>
          <div><SubmitButton className="btn pri">Save</SubmitButton></div>
        </form>
        <form action={changePassword} className="card pad stack own">
          <h2>{me.mustChangePassword ? 'Choose your own password' : 'Change password'}</h2>
          <div className="form-grid">
            <Field label="New password" name="password" type="password" autoComplete="new-password" required hint="At least 10 characters" />
            <Field label="Type it again" name="confirm" type="password" autoComplete="new-password" required />
          </div>
          <div><SubmitButton className="btn acc">Change password</SubmitButton></div>
        </form>
      </div>
    </>
  );
}
