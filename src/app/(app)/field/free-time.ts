/** Free time left on a container, with the red and amber days of Limits & thresholds. */
export function freeTime(settings: Record<string, unknown>) {
  const t = (settings['thresholds.free_time'] as { amber_days?: number; red_days?: number } | undefined) ?? {};
  return (d: number | null) => (d == null ? null : {
    cls: d <= (t.red_days ?? 3) ? 'bad' : d <= (t.amber_days ?? 5) ? 'warn' : 'ok',
    text: d < 0 ? `${-d} day${d === -1 ? '' : 's'} over` : d === 0 ? 'Last free day' : `${d} free day${d === 1 ? '' : 's'} left`,
  });
}
