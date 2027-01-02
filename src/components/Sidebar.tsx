import Link from 'next/link';
import { Suspense } from 'react';
import { Glyph, type GlyphName } from './Glyph';
import { Icon, Logo } from './Icon';
import { logout } from '@/app/actions';
import { isManager, canSeeBooks, canSeePrices, canWork } from '@/lib/roles';
import type { Profile } from '@/lib/auth';
import { GROUPS, type Group } from '@/lib/regime';
import { Avatar } from './ui';
import { NavGroup, NavSub } from './NavGroup';
import { NavLink } from './NavLink';
import { Menu } from './Menu';

export interface NavCounts { open: number; red: number; mine: number; next: number; toApprove: number; exceptions: number; groups: Record<Group, number> }

export function Sidebar({ me, counts, monthly, forecast, commercial, chase }: { me: Profile; counts: NavCounts; monthly: boolean; forecast: boolean; commercial: boolean; chase: number }) {
  const prices = canSeePrices(me.role), clerk = me.role === 'Field Clerk';
  const item = (href: string, icon: GlyphName, label: string, badge?: number, hot = false, also?: string) => (
    <NavLink key={href} href={href} also={also}>
      <Glyph name={icon} /><span className="lb">{label}</span>
      {badge ? <span className={`badge ${hot ? 'hot' : ''}`}>{badge}</span> : null}
    </NavLink>
  );
  const brand = <Link href="/dashboard" className="brand" aria-label="CONNEX Operations Platform, Command Center"><Logo /><span><b>CONNEX</b><span>Operations Platform</span></span></Link>;
  return (
    <Suspense>
      <Menu write={canWork(me.role, 'drop')} prices={prices} next={counts.next} red={counts.red} toApprove={counts.toApprove}>
        {brand}
        {canWork(me.role, 'open_file') && <NavLink href="/shipments/new" className="side-cta"><Icon name="plus" size={18} /><span className="lb">Open new file</span></NavLink>}
        <NavGroup label="Home" paths={['/dashboard', '/board', '/performance']} badge={counts.red} hot>
          {item('/dashboard', 'dash', 'Command Center', counts.red, true)}
          {item('/board', 'board', 'Status board')}
          {item('/performance', 'perf', 'Performance')}
        </NavGroup>
        <NavGroup label="Operations" paths={['/intake', '/field', '/shipments', '/exceptions', '/customers']} badge={clerk ? counts.next : counts.exceptions}>
          {canWork(me.role, 'drop') && item('/intake', 'upload', 'Drop a folder')}
          <NavSub label="Import, export and transit" path="/shipments" link={<NavLink href="/shipments" split><Glyph name="ship" /><span className="lb">Shipments & files</span>{counts.open > 0 && <span className="badge">{counts.open}</span>}</NavLink>}>
            {GROUPS.map((g) => <NavLink key={g.k} href={`/shipments?group=${g.k}`} className="nav kid"><span className="lb">{g.label}</span>{counts.groups[g.k] > 0 && <span className="badge">{counts.groups[g.k]}</span>}</NavLink>)}
          </NavSub>
          {item('/exceptions', 'alert', 'Exceptions & actions', counts.exceptions)}
          {prices && item('/customers', 'clients', 'Customers')}
          {canWork(me.role, 'field') && item('/field', 'truck', clerk ? 'My work' : 'Field work', clerk ? counts.next : undefined)}
        </NavGroup>
        {commercial && (
          <NavGroup label="Commercial" paths={['/commercial']} badge={chase} hot>
            {item('/commercial/quotations', 'tasks', 'Quotations')}
            {item('/commercial/rates', 'vessel', 'Supplier rates')}
            {item('/commercial/tracker', 'clock', 'Quotation tracker', chase, true)}
          </NavGroup>
        )}
        <NavGroup label="Finance & accounting" paths={['/payments', '/cash', '/reports/forecast', '/finance', '/statements']} badge={prices ? counts.toApprove : 0} hot>
          {prices ? item('/payments', 'pay', 'Payments & advances', counts.toApprove, true, '/cash') : item('/cash', 'cash', 'Cash advances')}
          {forecast && item('/reports/forecast', 'cash', 'Cash forecast')}
          {canSeeBooks(me.role) && item('/finance', 'fin', 'Finance')}
          {canSeeBooks(me.role) && item('/statements', 'note', 'Customer SOA')}
        </NavGroup>
        <NavGroup label="Warehouse" paths={['/warehouse', '/waybills']}>
          {item('/warehouse', 'warehouse', 'Warehouse & waybill', undefined, false, '/waybills')}
        </NavGroup>
        <NavGroup label="Reports" paths={['/reports/weekly', '/reports/monthly', '/reports/management', '/reports/aging']}>
          {item('/reports/weekly', 'report', 'Weekly report')}
          {monthly && item('/reports/monthly', 'month', 'Monthly report')}
          {monthly && item('/reports/management', 'note', 'Management report')}
          {item('/reports/aging', 'clock', 'Aging report')}
        </NavGroup>
        {isManager(me.role) && (
          <NavGroup label="Admin" paths={['/import', '/settings']}>
            {item('/import', 'importer', 'Import register')}
            {item('/settings', 'settings', 'Limits & thresholds')}
            {item('/settings/users', 'users', 'Staff & logins')}
          </NavGroup>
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
