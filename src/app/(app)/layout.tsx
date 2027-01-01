import Link from 'next/link';
import { Suspense } from 'react';
import { requireMe } from '@/lib/auth';
import { Sidebar } from '@/components/Sidebar';
import { Icon } from '@/components/Icon';
import { Toast } from '@/components/Toast';
import { ok, loadWorkingFacts, loadSettings } from '@/lib/data';
import { evaluate, targets } from '@/lib/sla';
import { canDecide, canSeeCommercial, canSeeForecast, canSeeMonthly, canWrite } from '@/lib/roles';
import { GROUPS, groupOf, type Group } from '@/lib/regime';
import { db } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const me = await requireMe();
  const sb = db();
  const [rows, settings, pr, ex, lim] = ok(await Promise.all([
    loadWorkingFacts(), loadSettings(),
    sb.from('payment_requests').select('id', { count: 'exact', head: true }).eq('status', 'Submitted').eq('archived', false),
    sb.from('exceptions').select('id', { count: 'exact', head: true }).is('resolved_at', null).eq('archived', false),
    sb.from('limit_requests').select('kind, measure, requested_by').eq('status', 'Waiting').limit(1000),
  ]));
  const cfg = targets(settings);
  const counts = {
    open: rows.length,
    red: rows.filter((r) => evaluate(r, cfg).some((f) => f.severity === 'bad')).length,
    mine: rows.filter((r) => r.assigned_officer_id === me.profile.id || r.next_action_owner_id === me.profile.id).length,
    next: rows.filter((r) => r.next_action_owner_id === me.profile.id).length,
    toApprove: (pr.count ?? 0) + (lim.data ?? []).filter((q) => canDecide(q, me.profile.id, me.profile.role, settings)).length,
    exceptions: ex.count ?? 0,
    groups: Object.fromEntries(GROUPS.map((g) => [g.k, rows.filter((r) => groupOf(r) === g.k).length])) as Record<Group, number>,
  };
  const commercial = canSeeCommercial(me.profile, settings);
  // Quotations to contact the client about today or earlier.
  const chase = commercial ? ok(await sb.from('quotations').select('id', { count: 'exact', head: true }).eq('status', 'Sent').eq('archived', false).lte('follow_up_on', new Date().toISOString().slice(0, 10))).count ?? 0 : 0;
  return (
    <div className="shell">
      <a href="#main" className="skip-link">Skip to content</a>
      <Sidebar me={me.profile} counts={counts} monthly={canSeeMonthly(me.profile, settings)} forecast={canSeeForecast(me.profile, settings)} commercial={commercial} chase={chase} />
      <main className={`main ${canWrite(me.profile.role) ? '' : 'readonly'}`} id="main" tabIndex={-1}>
        {me.mustChangePassword && (
          <div className="callout orange no-print">
            <Icon name="lock" />
            <span>You are using a one-time password. <Link href="/account">Choose your own password</Link> before you continue.</span>
          </div>
        )}
        {children}
        <Suspense><Toast /></Suspense>
      </main>
    </div>
  );
}
