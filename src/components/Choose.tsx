'use client';
import { useRouter } from 'next/navigation';

/** A choice that opens the page for it. `base` holds the other choices. */
export function Choose({ label, name, value, base, all, options }: { label: string; name: string; value: string; base: string; all: string; options: { value: string; label: string }[] }) {
  const router = useRouter();
  return <select key={value} className="input auto" aria-label={label} defaultValue={value} onChange={(e) => { const [path, q] = base.split('?'), u = new URLSearchParams(q); if (e.target.value) u.set(name, e.target.value); else u.delete(name); router.push(`${path}?${u}`); }}>
    <option value="">{all}</option>{options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>;
}
