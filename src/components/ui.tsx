import Link from 'next/link';
import { avatarColor, initials, money } from '@/lib/format';
import { pill as pillCls, STAGES, stageNo, type Stage } from '@/lib/constants';
import { Art, type ArtName } from './Art';
import { Icon } from './Icon';

const SIGN: Record<string, string> = { bad: 'alert', warn: 'clock', ok: 'check' };

/** A status: always a word with its sign, never colour alone. */
export function Pill({ cls, v, children, title }: { cls?: string; v?: string | null; children?: React.ReactNode; title?: string }) {
  const c = cls ?? pillCls(v);
  return <span className={`pill ${c}`} title={title}>{SIGN[c] && <Icon name={SIGN[c]} size={14} stroke={2} />}{children ?? v}</span>;
}

export function Avatar({ name, size = 28 }: { name: string; size?: number }) {
  return <span className="av" style={{ background: avatarColor(name), width: size, height: size }} title={name} role="img" aria-label={name}>{initials(name)}</span>;
}

export function Person({ name }: { name?: string | null }) {
  if (!name) return <span className="muted">—</span>;
  return <span className="row nowrap"><Avatar name={name} size={24} />{name}</span>;
}

/** Under an amount in another currency: what it is in GHS, at the rate of that record. */
export function InGhs({ v }: { v: { amount: number; currency: string; fx_rate: number } }) {
  return v.currency === 'GHS' ? null : <div className="xs muted">{money(v.amount * v.fx_rate)} at {v.fx_rate}</div>;
}

/** The dark band on top of every page: where you are, what it is, what you can do here, and (sometimes) the figures. */
export function PageHead({ title, sub, crumb, actions, children, mono, art }: { title: React.ReactNode; sub?: React.ReactNode; crumb?: React.ReactNode; actions?: React.ReactNode; children?: React.ReactNode; mono?: boolean; art?: ArtName }) {
  return (
    <header className="page-head">
      <div className="head-main">{art && <Art name={art} size={88} className="head-art" />}<div className="stack xs-gap">{crumb && <p className="small muted">{crumb}</p>}<h1 className={mono ? 'mono' : undefined}>{title}</h1>{sub && <div className="muted">{sub}</div>}</div></div>
      {actions && <div className="row no-print">{actions}</div>}
      {children}
    </header>
  );
}

/** Two pages behind one menu item: the button to go to the other. */
const PAIRS = { money: [['/payments', 'Payments'], ['/cash', 'Cash advances']], store: [['/warehouse', 'Warehouse'], ['/waybills', 'Waybill (CMR)']] } as const;
export function Pair({ of, on }: { of: keyof typeof PAIRS; on: string }) {
  return <nav className="seg" aria-label="Switch page">{PAIRS[of].map(([href, label]) => <Link key={href} href={href} className={on === href ? 'on' : ''} aria-current={on === href ? 'page' : undefined}>{label}</Link>)}</nav>;
}

/** One number of the strip in the page band, with a link to the list behind it. */
export function Fig({ v, n, href, bad, art }: { v: React.ReactNode; n: React.ReactNode; href?: string; bad?: boolean; art?: ArtName }) {
  const inner = <><span className="v">{v}</span><span className="n">{n}</span>{art && <Art name={art} />}</>;
  const cls = `fig ${bad ? 'bad' : ''} ${art ? 'has-art' : ''}`;
  return href ? <Link href={href} className={cls}>{inner}</Link> : <div className={cls}>{inner}</div>;
}

/** The 3D picture that goes with an icon name, where there is one. */
const PICTURE: Record<string, ArtName> = { done: 'shield', ship: 'ship', vessel: 'vessel', warehouse: 'warehouse', lock: 'lock', search: 'search', cash: 'coins', pay: 'pay', truck: 'truck', upload: 'folder', clients: 'customers', alert: 'shield', file: 'files', report: 'invoice' };

/** What belongs here, and the button that fills it. */
export function Empty({ children, icon, action }: { children: React.ReactNode; icon?: string; action?: React.ReactNode }) {
  return <div className="empty">{icon && (PICTURE[icon] ? <Art name={PICTURE[icon]} size={104} /> : <Icon name={icon} size={32} stroke={1.5} />)}<p>{children}</p>{action && <div className="row write">{action}</div>}</div>;
}

/** The voyage line, small: how far along the stages a file is. */
export function StageMini({ status }: { status: Stage }) {
  const n = stageNo(status);
  return <span className="voy" role="img" aria-label={`Stage ${n} of ${STAGES.length}`} title={`Stage ${n} of ${STAGES.length}: ${status}`}><i className="d" style={{ flexGrow: n - 1 }} /><Icon name="vessel" size={18} /><i style={{ flexGrow: STAGES.length - n }} /></span>;
}

/** The voyage line of one file, with the date each stage was reached. */
export function Voyage({ status, reached }: { status: Stage; reached: (s: Stage) => { date: string; full: string } | null }) {
  const n = stageNo(status), at = reached(status);
  return (
    <div className="contain">
      <ol className="voyage">
        {STAGES.map((st, i) => {
          const d = reached(st);
          return (
            <li key={st} className={i + 1 < n ? 'done' : i + 1 === n ? 'now' : ''} title={d ? `${st}: ${d.full}` : st} aria-current={i + 1 === n ? 'step' : undefined}>
              {i + 1 === n && <span className="ship" key={status}><Art name="vessel" size={60} /></span>}
              <span>{st}{d && <span className="xs muted">{d.date}</span>}</span>
            </li>);
        })}
      </ol>
      <p className="voyage-now"><b>Stage {n} of {STAGES.length}: {status}</b>{at && <span className="muted">, since {at.date}</span>}</p>
    </div>
  );
}

export type SP = { [k: string]: string | string[] | undefined };
export const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
