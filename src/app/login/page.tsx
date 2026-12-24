import { redirect } from 'next/navigation';
import { login } from '@/app/actions';
import { Logo, Icon } from '@/components/Icon';
import { SubmitButton } from '@/components/SubmitButton';
import { getMe } from '@/lib/auth';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Sign in' };

/** A container vessel at the quay, drawn in the app's own line style. */
function Quay() {
  const stacks = [[250, 3], [300, 4], [350, 4], [400, 3], [450, 4], [500, 2]] as const;
  return (
    <svg className="art" viewBox="0 0 720 360" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
      <path d="M0 330h720M70 330V70M120 330V70M70 70h50M30 96h330M95 70l120 26M95 70L40 96M70 180h50M70 180l50-84M120 330l-50-150M290 96v46M276 142h28" />
      <path d="M190 262h420l-34 56H222zM222 318h354M556 262v-74h36v74M556 206h36M574 188v-30" />
      {stacks.map(([x, n]) => Array.from({ length: n }, (_, i) => <path key={`${x}-${i}`} d={`M${x - 34} ${262 - i * 22}v-22h46v22zM${x - 22} ${262 - i * 22}v-22M${x - 11} ${262 - i * 22}v-22M${x} ${262 - i * 22}v-22`} />))}
      <path d="M150 346q20-10 40 0t40 0 40 0 40 0 40 0 40 0 40 0 40 0 40 0 40 0 40 0 40 0" />
    </svg>
  );
}

export default async function LoginPage(props: { searchParams: Promise<{ err?: string }> }) {
  const searchParams = await props.searchParams;
  const me = await getMe();
  if (me?.profile?.active && !me.profile.archived) redirect('/dashboard');
  const err = searchParams.err === 'inactive' ? 'Your account is not active yet. Ask the Operations Manager to activate it.' : searchParams.err;
  return (
    <main className="login">
      <section className="login-hero">
        <div className="brand"><Logo size={44} /><span><b>CONNEX AFRICA</b><span>Customs clearing &amp; freight forwarding</span></span></div>
        <div className="hero-text"><h2>Operations platform</h2><p className="small muted foot">For CONNEX staff only. Every change is recorded with a name and a time.</p></div>
        <Quay />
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
