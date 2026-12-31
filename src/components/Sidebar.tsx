import Link from 'next/link';
import { Suspense } from 'react';
import { Glyph, type GlyphName } from './Glyph';
import { Icon, Logo } from './Icon';
import { logout } from '@/app/actions';
import { isManager, canSeeFinance, canSeePrices, canWork } from '@/lib/roles';
import type { Profile } from '@/lib/auth';
import { Avatar } from './ui';
import { NavLink } from './NavLink';
import { Menu } from './Menu';

export interface NavCounts { open: number; red: number; mine: number; next: number; toApprove: number; exceptions: number }

export function Sidebar({ me, counts, monthly, forecast }: { me: Profile; counts: NavCounts; monthly: boolean; forecast: boolean }) {
  const item = (href: string, icon: GlyphName, label: string, badge?: number, hot = false) => (
    <NavLink key={href} href={href}>
      <Glyph name={icon} /><span className="lb">{label}</span>
      {badge ? <span className={`badge ${hot ? 'hot' : ''}`}>{badge}</span> : null}
    </NavLink>
  );
  const brand = <Link href="/dashboard" className="brand" aria-label="CONNEX Operations Platform, Command Center"><Logo /><span><b>CONNEX</b><span>Operations Platform</span></span></Link>;
  return (
    <Suspense>
      <Menu write={canWork(me.role, 'drop')} prices={canSeePrices(me.role)} next={counts.next} red={counts.red} toApprove={counts.toApprove}>
        {brand}
        {canWork(me.role, 'open_file') && <NavLink href="/shipments/new" className="side-cta"><Icon name="plus" size={18} /><span className="lb">Open new file</span></NavLink>}
        <div className="nav-group">
          <span className="nav-label">Overview</span>
          {item('/dashboard', 'dash', 'Command Center', counts.red, true)}
          {canSeeFinance(me.role) && item('/finance', 'fin', 'Finance')}
          {monthly && item('/reports/monthly', 'month', 'Monthly dashboard')}
          {forecast && item('/reports/forecast', 'cash', 'Cash flow forecast')}
          {item('/reports/aging', 'clock', 'Aging report')}
          {item('/performance', 'perf', 'Performance')}
          {item('/board', 'board', 'Status board')}
        </div>
        <div className="nav-group">
          <span className="nav-label">Operations</span>
          {canWork(me.role, 'drop') && item('/intake', 'upload', 'Drop a folder')}
          {canWork(me.role, 'field') && item('/field', 'truck', me.role === 'Field Clerk' ? 'My work' : 'Field work', me.role === 'Field Clerk' ? counts.next : undefined)}
          {item('/shipments', 'ship', 'Shipments', counts.open)}
          {item('/shipments?view=mine', 'tasks', 'My files', counts.mine)}
          {canSeePrices(me.role) && item('/payments', 'pay', 'Payments', counts.toApprove, true)}
          {item('/cash', 'cash', 'Cash advances')}
          {item('/exceptions', 'alert', 'Exceptions & actions', counts.exceptions)}
          {item('/waybills', 'waybill', 'Waybill (CMR)')}
          {item('/warehouse', 'warehouse', 'Warehouse')}
          {canSeePrices(me.role) && item('/customers', 'clients', 'Customers')}
          {item('/reports/weekly', 'report', 'Weekly report')}
        </div>
        {isManager(me.role) && (
          <div className="nav-group">
            <span className="nav-label">Admin</span>
            {item('/import', 'importer', 'Import register')}
            {item('/settings', 'settings', 'Limits & thresholds')}
            {item('/settings/users', 'users', 'Staff & logins')}
          </div>
        )}
        <div className="me">
          <Avatar name={me.full_name} size={36} />
          <div className="me-text">
            <b>{me.full_name}</b>
            <span className="role">{me.role}{me.desk ? ` · ${me.desk}` : ''}</span>
            <span className="me-links">
              <Link href="/account">Account</Link>
              <form action={logout}><button type="submit">Sign out</button></form>
            </span>
          </div>
        </div>
      </Menu>
      <div className="topbar">{brand}<Link href="/account" aria-label="Account"><Avatar name={me.full_name} size={36} /></Link></div>
    </Suspense>
  );
}
