/** One permit of a file with its own dates (YYYY-MM-DD). Kept in shipments.permits. */
export type Permit = { name: string; submitted_on: string | null; approved_on: string | null };

/** The permits to choose from, most used first. Another name can be typed. */
export const PERMITS = ['IDF', 'GSA', 'EPA', 'FDA', 'GCUS', 'LOC', 'NPA', 'APD', 'ECOM', 'CUST', 'NCA'];

/** The same tidying as private.permits_to_file() in the database. */
export const permitName = (v: string) => v.replace(/[,;/&+\s]+/g, ' ').trim().toUpperCase().slice(0, 40).trim();
export const splitPermits = (v?: string | null) => [...new Set((v ?? '').split(/[,;/&+]/).map(permitName).filter(Boolean))];

type File = { permits?: unknown; permit_agencies: string | null; permits_applied_on: string | null; permits_approved_on: string | null; permit_status: string | null };
/**
 * The permits of a file. A file from before this list has one pair of dates for all its permits, so every permit shows that pair.
 * When only a part was approved nobody recorded which part, so the approval dates stay empty.
 */
export function permitsOf(s: File): Permit[] {
  if (Array.isArray(s.permits)) return s.permits as Permit[];
  const partly = s.permit_status === 'Partially Approved';
  return splitPermits(s.permit_agencies).map((name) => ({ name, submitted_on: s.permits_applied_on, approved_on: partly ? null : s.permits_approved_on }));
}
