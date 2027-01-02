import { redirect } from 'next/navigation';
import { logout } from '@/app/actions';
import { PortScene } from '@/components/Art';
import { Logo } from '@/components/Icon';
import { ConnectPhone, EnterCode } from '@/components/SignInCode';
import { homeOf } from '@/lib/roles';
import { getMe } from '@/lib/auth';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Sign-in code' };

export default async function CodePage() {
  const me = await getMe();
  if (!me) redirect('/login');
  if (!me.profile?.active || me.profile.archived) redirect('/login?err=inactive');
  if (me.step === 'ok') redirect(homeOf(me.profile.role));
  return (
    <main className="login">
      <section className="login-hero">
        <div className="brand"><Logo size={60} /><span><b>CONNEX AFRICA</b><span>Customs clearing &amp; freight forwarding</span></span></div>
        <div className="hero-text"><h2>Operations platform</h2><p className="small muted foot">For CONNEX staff only. Every change is recorded with a name and a time.</p></div>
        <PortScene />
      </section>
      <section className="login-form">
        <div className="login-card stack">
          {me.step === 'code'
            ? <><div><h1>Enter your code</h1><p className="muted">Open the authenticator app on your phone and type the code for CONNEX Operations.</p></div><EnterCode /><p className="small muted">New or lost phone? Ask a manager to reset your code.</p></>
            : <><div><h1>Connect your phone</h1><p className="muted">To keep our files safe, everyone signs in with a password and a code from their phone. You do this once.</p></div><ConnectPhone /></>}
          <form action={logout}><button className="btn sm" type="submit">Sign out</button></form>
        </div>
      </section>
    </main>
  );
}
