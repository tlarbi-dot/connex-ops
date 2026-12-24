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
}

export const getMe = cache(async (): Promise<Me | null> => {
  const supabase = db();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: profile, error } = await supabase.from('profiles').select('*').eq('user_id', user.id).maybeSingle();
  if (error) throw new Error(`Database: ${error.message}`);
  return {
    authId: user.id,
    email: user.email ?? '',
    profile,
    mustChangePassword: Boolean(user.user_metadata?.must_change_password),
  };
});

/** The signed-in user with an active profile, or a redirect. */
export async function requireMe(): Promise<Me & { profile: Profile }> {
  const me = await getMe();
  if (!me) redirect('/login');
  if (!me.profile || !me.profile.active || me.profile.archived) redirect('/login?err=inactive');
  return me as Me & { profile: Profile };
}
