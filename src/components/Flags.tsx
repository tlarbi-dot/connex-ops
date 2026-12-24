import type { Flag } from '@/lib/sla';
import { Pill } from './ui';

export function Flags({ flags, max = 3 }: { flags: Flag[]; max?: number }) {
  if (!flags.length) return <Pill cls="ok">On track</Pill>;
  return (
    <span className="row tight">
      {flags.slice(0, max).map((f) => <Pill key={f.key} cls={f.severity} title={f.problem}>{f.label}</Pill>)}
      {flags.length > max && <span className="xs muted" title={flags.slice(max).map((f) => f.label).join(', ')}>+{flags.length - max} more</span>}
    </span>
  );
}
