import Link from 'next/link';
import { avatarColor, initials } from '@/lib/format';
import { pill as pillCls, STAGES, stageNo, type Stage } from '@/lib/constants';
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

/** The dark band on top of every page: where you are, what it is, what you can do here, and (sometimes) the figures. */
export function PageHead({ title, sub, crumb, actions, children, mono }: { title: React.ReactNode; sub?: React.ReactNode; crumb?: React.ReactNode; actions?: React.ReactNode; children?: React.ReactNode; mono?: boolean }) {
  return (
    <header className="page-head">
      <div className="stack xs-gap">{crumb && <p className="small muted">{crumb}</p>}<h1 className={mono ? 'mono' : undefined}>{title}</h1>{sub && <div className="muted">{sub}</div>}</div>
      {actions && <div className="row no-print">{actions}</div>}
      {children}
    </header>
  );
}

/** One number of the strip in the page band, with a link to the list behind it. */
export function Fig({ v, n, href, bad }: { v: React.ReactNode; n: React.ReactNode; href?: string; bad?: boolean }) {
  const inner = <><span className="v">{v}</span><span className="n">{n}</span></>;
  const cls = `fig ${bad ? 'bad' : ''}`;
  return href ? <Link href={href} className={cls}>{inner}</Link> : <div className={cls}>{inner}</div>;
}

/** What belongs here, and the button that fills it. */
export function Empty({ children, icon, action }: { children: React.ReactNode; icon?: string; action?: React.ReactNode }) {
  return <div className="empty">{icon && <Icon name={icon} size={32} stroke={1.5} />}<p>{children}</p>{action && <div className="row write">{action}</div>}</div>;
}

/** The voyage line, small: how far along the nine stages a file is. */
export function StageMini({ status }: { status: Stage }) {
  const n = stageNo(status);
  return <span className="voy" role="img" aria-label={`Stage ${n} of 9`} title={`Stage ${n} of 9: ${status}`}><i className="d" style={{ flexGrow: n - 1 }} /><Icon name="vessel" size={18} /><i style={{ flexGrow: 9 - n }} /></span>;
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
              {i + 1 === n && <span className="ship" key={status}><Icon name="vessel" size={18} /></span>}
              <span>{st}{d && <span className="xs muted">{d.date}</span>}</span>
            </li>);
        })}
      </ol>
      <p className="voyage-now"><b>Stage {n} of 9: {status}</b>{at && <span className="muted">, since {at.date}</span>}</p>
    </div>
  );
}

export type SP = { [k: string]: string | string[] | undefined };
export const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
