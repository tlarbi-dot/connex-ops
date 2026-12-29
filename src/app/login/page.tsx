import { redirect } from 'next/navigation';
import { login } from '@/app/actions';
import { PortScene } from '@/components/Art';
import { Logo, Icon } from '@/components/Icon';
import { SubmitButton } from '@/components/SubmitButton';
import { homeOf } from '@/lib/roles';
import { getMe } from '@/lib/auth';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Sign in' };

export default async function LoginPage(props: { searchParams: Promise<{ err?: string }> }) {
  const searchParams = await props.searchParams;
  const me = await getMe();
  if (me?.profile?.active && !me.profile.archived) redirect(homeOf(me.profile.role));
  const err = searchParams.err === 'inactive' ? 'Your account is not active yet. Ask the Operations Manager to activate it.' : searchParams.err;
  return (
    <main className="login">
      <section className="login-hero">
        <div className="brand"><Logo size={60} /><span><b>CONNEX AFRICA</b><span>Customs clearing &amp; freight forwarding</span></span></div>
        <div className="hero-text"><h2>Operations platform</h2><p className="small muted foot">For CONNEX staff only. Every change is recorded with a name and a time.</p></div>
        <PortScene />
      </section>
      <section className="login-form">
        <form action={login} className="stack">
          <div><h1>Sign in</h1><p className="muted">Use your work email.</p></div>
          {err && <div className="callout red" role="alert"><Icon name="alert" /> {err}</div>}
          <label className="fld">Work email<input name="email" type="email" autoComplete="username" required autoFocus /></label>
          <label className="fld">Password<input name="password" type="password" autoComplete="current-password" required /></label>
          <SubmitButton className="btn acc" busy="Signing in…">Sign in</SubmitButton>
          <p className="small muted">Forgot your password or need an account? Ask the Operations Manager.</p>
        </form>
      </section>
    </main>
  );
}
