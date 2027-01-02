import 'server-only';
import { cache } from 'react';
import { redirect } from 'next/navigation';
import { db } from './supabase/server';
import type { Tables } from './database.types';

export type Profile = Tables<'profiles'>;
export interface Me {
  authId: string;
  email: string;
  profile: Profile | null;
  mustChangePassword: boolean;
  /** What is still missing from this sign-in. The database decides, and shows nothing until it is 'ok'. */
  step: 'ok' | 'code' | 'setup';
  /** The phones that can make a sign-in code. */
  phones: { id: string; added: string }[];
}

export const getMe = cache(async (): Promise<Me | null> => {
  const supabase = db();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const [{ data: profile, error }, { data: step, error: se }] = await Promise.all([
    supabase.from('profiles').select('*').eq('user_id', user.id).maybeSingle(), supabase.rpc('sign_in_step')]);
  if (error || se) throw new Error(`Database: ${(error ?? se)!.message}`);
  return {
    authId: user.id,
    email: user.email ?? '',
    profile,
    mustChangePassword: Boolean(user.user_metadata?.must_change_password),
    step: step as Me['step'],
    phones: (user.factors ?? []).filter((f) => f.factor_type === 'totp' && f.status === 'verified').map((f) => ({ id: f.id, added: f.created_at })),
  };
});

/** The signed-in user with an active profile, or a redirect. */
export async function requireMe(): Promise<Me & { profile: Profile }> {
  const me = await getMe();
  if (!me) redirect('/login');
  if (!me.profile || !me.profile.active || me.profile.archived) redirect('/login?err=inactive');
  if (me.step !== 'ok') redirect('/login/code');
  return me as Me & { profile: Profile };
}
