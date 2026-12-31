import 'server-only';
import { cookies } from 'next/headers';
import { createServerClient } from '@supabase/ssr';
import { patient } from './patient';
import type { Database } from '@/lib/database.types';

/** Supabase client acting as the signed-in user: row-level security applies. */
export function db() {
  return createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      // Our own fetch keeps the time limit and asks once more for a read, never for a save.
      db: { retry: false },
      global: { fetch: patient() },
      cookies: {
        getAll: async () => (await cookies()).getAll(),
        setAll: async (list) => {
          try {
            const store = await cookies();
            list.forEach(({ name, value, options }) => store.set(name, value, options));
          } catch {
            // Called from a server component: proxy.ts refreshes the session instead.
          }
        },
      },
    },
  );
}
