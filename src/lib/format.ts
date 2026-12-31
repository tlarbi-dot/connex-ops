// Ghana is on GMT all year, so UTC is local time.

function parse(v?: string | null): Date | null {
  if (!v) return null;
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(v) ? v + 'T00:00:00Z' : v);
  return isNaN(d.getTime()) ? null : d;
}

const two = (n: number) => String(n).padStart(2, '0');

/** Every date in the app reads DD/MM/YYYY. */
export function fmtDate(v?: string | null): string {
  const d = parse(v);
  return d ? `${two(d.getUTCDate())}/${two(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}` : '—';
}

/** DD/MM/YYYY, HH:MM */
export function fmtDateTime(v?: string | null): string {
  const d = parse(v);
  return d ? `${fmtDate(v)}, ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}` : '—';
}

/** What a date box shows: empty instead of a dash, no comma before the time. */
export const showDate = (v?: string | null) => (parse(v) ? fmtDate(v) : '');
export const showDateTime = (v?: string | null) => { const iso = toInputDateTime(v && v.length === 16 ? `${v}Z` : v); return iso ? `${fmtDate(iso.slice(0, 10))} ${iso.slice(11)}` : ''; };

/** Reads a typed date: DD/MM/YYYY (also 5/1/27 or 05.01.2027) or YYYY-MM-DD. Null when there is no such day. Day first, always. */
export function toIsoDate(v?: string | null): string | null {
  const t = v?.trim() ?? '';
  const a = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t), b = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})$/.exec(t);
  const [y, m, d] = a ? [a[1]!, a[2]!, a[3]!] : b ? [b[3]!.length === 2 ? `20${b[3]}` : b[3]!, b[2]!, b[1]!] : ['', '', ''];
  if (!y || Number(y) < 1900 || Number(y) > 2199) return null;
  const iso = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`, day = new Date(`${iso}T00:00:00Z`);
  return !isNaN(day.getTime()) && day.toISOString().slice(0, 10) === iso ? iso : null;
}
/** The same with a time, as YYYY-MM-DDTHH:MM in Ghana time. */
export function toIsoDateTime(v?: string | null): string | null {
  const m = /^(\S+?)(?:,?\s+|T)(\d{1,2}):(\d{2})$/.exec(v?.trim() ?? '');
  const day = toIsoDate(m?.[1]);
  return m && day && Number(m[2]) < 24 && Number(m[3]) < 60 ? `${day}T${m[2]!.padStart(2, '0')}:${m[3]}` : null;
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

/** For accounts: always two decimals, and a loss or a credit in brackets. */
export function exact(v?: number | null, currency = 'GHS'): string {
  if (v == null) return '—';
  const sym = currency === 'GHS' ? 'GH₵' : currency === 'USD' ? '$' : currency + ' ', n = Math.abs(v) < 0.005 ? 0 : v;
  const s = `${sym}${Math.abs(n).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return n < 0 ? `(${s})` : s;
}

export function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join('');
}

const AVATAR = ['#B45309', '#4338CA', '#9D174D', '#1D4ED8', '#0369A1', '#475569', '#166534', '#7C2D12'];
export function avatarColor(name: string): string {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return AVATAR[h % AVATAR.length];
}

/** "1 file", "4 files" */
export const count = (n: number, one: string, many = one + 's') => `${n.toLocaleString('en-GB')} ${n === 1 ? one : many}`;
