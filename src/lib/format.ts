const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// Ghana is on GMT all year, so UTC is local time.

function parse(v?: string | null): Date | null {
  if (!v) return null;
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(v) ? v + 'T00:00:00Z' : v);
  return isNaN(d.getTime()) ? null : d;
}

export function fmtDate(v?: string | null, withYear = false): string {
  const d = parse(v);
  if (!d) return '—';
  const s = `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
  return withYear || d.getUTCFullYear() !== new Date().getUTCFullYear() ? `${s} ${d.getUTCFullYear()}` : s;
}

export function fmtDateTime(v?: string | null): string {
  const d = parse(v);
  if (!d) return '—';
  return `${fmtDate(v)}, ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}

/** "in 5 h", "2 d ago" */
export function relTime(v?: string | null, now = Date.now()): string {
  const d = parse(v);
  if (!d) return '';
  const h = (d.getTime() - now) / 3_600_000;
  const a = Math.abs(h);
  const s = a < 1 ? `${Math.max(1, Math.round(a * 60))} min` : a < 48 ? `${Math.round(a)} h` : `${Math.round(a / 24)} d`;
  return h >= 0 ? `in ${s}` : `${s} ago`;
}

export const isPast = (v?: string | null) => { const d = parse(v); return !!d && d.getTime() < Date.now(); };

export function toInputDate(v?: string | null): string {
  return v ? v.slice(0, 10) : '';
}
export function toInputDateTime(v?: string | null): string {
  const d = parse(v);
  return d ? d.toISOString().slice(0, 16) : '';
}

export function money(v?: number | null, currency = 'GHS'): string {
  if (v == null) return '—';
  const sym = currency === 'GHS' ? 'GH₵' : currency === 'USD' ? '$' : currency + ' ';
  return `${v < 0 ? '−' : ''}${sym}${Math.abs(v).toLocaleString('en-GB', { maximumFractionDigits: 0 })}`;
}

export function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join('');
}

const AVATAR = ['#B45309', '#4338CA', '#9D174D', '#0F766E', '#0369A1', '#475569', '#166534', '#7C2D12'];
export function avatarColor(name: string): string {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return AVATAR[h % AVATAR.length];
}

/** "1 file", "4 files" */
export const count = (n: number, one: string, many = one + 's') => `${n.toLocaleString('en-GB')} ${n === 1 ? one : many}`;
