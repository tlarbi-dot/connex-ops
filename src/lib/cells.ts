/** What a table cell sends to Excel when that is not simply the text on screen. */
type Value = string | number | null | undefined;

/** Times leave as Ghana time (GMT), to the minute. */
const clean = (v: Value) => (typeof v === 'string' && /^\d{4}-\d\d-\d\dT/.test(v) ? new Date(v).toISOString().slice(0, 16) : v ?? null);

/**
 * <td {...x(1234.5, { Currency: 'USD' })}>: the exact value of the cell, then extra columns that come right after it.
 * Dates are given as in the database; they become real Excel dates.
 */
export const x = (value: Value, more?: Record<string, Value>) => ({
  'data-x': JSON.stringify(clean(value)),
  ...(more && { 'data-more': JSON.stringify(Object.fromEntries(Object.entries(more).map(([k, v]) => [k, clean(v)]))) }),
});

/** An amount for Excel with its currency, its exchange rate and its value in GHS. */
export const xMoney = (amount: number | null | undefined, currency: string, rate: number, more?: Record<string, Value>) =>
  x(amount, { Currency: currency, 'Exchange rate': rate, 'Amount in GHS': amount == null ? null : Math.round(amount * rate * 100) / 100, ...more });
