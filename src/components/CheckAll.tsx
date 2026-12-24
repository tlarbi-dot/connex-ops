'use client';
/** Ticks every file in the list. */
export function CheckAll() {
  return <input type="checkbox" aria-label="Tick all files on this page" onChange={(e) => e.currentTarget.closest('table')?.querySelectorAll<HTMLInputElement>('input[name=ids]').forEach((x) => { x.checked = e.currentTarget.checked; })} />;
}
