'use client';
import { useRouter } from 'next/navigation';

type Opt = { value: string; label: string };
/** Month and customer. Choosing one opens the page for it; the other choices stay. */
export function Pickers({ months, customers, month, customer, cur, by, children }: { months: Opt[]; customers: Opt[]; month: string; customer: string; cur: string; by: string; children?: React.ReactNode }) {
  const router = useRouter();
  const go = (m: string, c: string) => router.push(`/reports/monthly?${new URLSearchParams({ m, cur, ...(by && { by }), ...(c && { customer: c }) })}`);
  return (
    <>
      <select key={`m${month}`} className="input auto" aria-label="Month" defaultValue={month} onChange={(e) => go(e.target.value, customer)}>{months.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
      {children}
      <select key={`c${customer}`} className="input auto" aria-label="Customer" defaultValue={customer} onChange={(e) => go(month, e.target.value)}><option value="">All customers</option>{customers.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
    </>
  );
}
