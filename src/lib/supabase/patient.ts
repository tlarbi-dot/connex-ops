/** How long to wait for one answer from the database. */
export const WAIT = 8000;
/** Functions that only read, although they are called with POST. */
const READS = /\/rest\/v1\/rpc\/(field_files|field_customers|field_trucks|sign_in_step|sign_in_codes)$/;
const BUSY = new Set([502, 503, 504, 520, 521, 522, 523, 524]);

/**
 * Fetch for the database. The free server is sometimes slow for a minute, so a read that gets no answer is asked once more.
 * A save is never sent again: nobody knows whether the first one arrived.
 */
export function patient(send: typeof fetch = fetch, wait = WAIT, pause = () => 200 + Math.random() * 600): typeof fetch {
  return async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (!url.pathname.startsWith('/rest/v1/')) return send(input, init);
    const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
    const reads = method === 'GET' || method === 'HEAD' || (method === 'POST' && READS.test(url.pathname));
    const once = async () => {
      const stop = new AbortController(), t = setTimeout(() => stop.abort(), wait);
      try { return await send(input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, stop.signal]) : stop.signal }); } finally { clearTimeout(t); }
    };
    let why: string;
    try {
      const res = await once();
      if (!reads || !BUSY.has(res.status)) return res;
      why = String(res.status);
      await res.body?.cancel();
    } catch (e) {
      if (!reads || init?.signal?.aborted) throw e;
      why = (e as Error).name;
    }
    // Only the name of the list: the rest of the address can hold what somebody searched for.
    console.warn(`Database slow, asking again: ${url.pathname} (${why})`);
    await new Promise((r) => setTimeout(r, pause()));
    return once();
  };
}
