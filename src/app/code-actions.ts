'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { db } from '@/lib/supabase/server';
import { getMe, requireMe } from '@/lib/auth';
import { act, bool, friendly, go, str } from '@/lib/action';
import { canSetLimits, homeOf, isManager } from '@/lib/roles';

/** What the browser shows while a phone is being connected. The key is shown once and never stored by the app. */
export interface Connect { id?: string; qr?: string; key?: string; err?: string }
const MAX_PHONES = 2;
const BAD_CODE = 'That code is not right, or it is too old. Type the newest code from the app. If it keeps failing, check that the time on the phone is set automatically.';
const why = (e: { message: string; code?: string }) =>
  e.code === 'mfa_verification_failed' || e.code === 'mfa_challenge_expired' ? BAD_CODE
    : e.code === 'mfa_totp_enroll_not_enabled' || e.code === 'mfa_totp_verify_not_enabled' ? 'Codes are switched off in Supabase. Turn on the authenticator app under Authentication, Multi-Factor.'
    : e.code === 'over_request_rate_limit' ? 'Too many tries. Wait a few minutes, then try again.' : e.message;
const digits = (fd: FormData) => (str(fd, 'code') ?? '').replace(/\D/g, '');

/** Signed in with a password, and active. The code itself may still be missing. */
async function half() {
  const me = await getMe();
  if (!me) redirect('/login');
  if (!me.profile?.active || me.profile.archived) redirect('/login?err=inactive');
  return me;
}

/** Connects a phone: the first call gives the square to scan, the next ones check the code. */
export async function connectPhone(was: Connect, fd: FormData): Promise<Connect> {
  const me = await half(), sb = db();
  if (me.step === 'code') redirect('/login/code');                // somebody with a phone must use it before adding another
  if (me.phones.length >= MAX_PHONES) return { err: 'Two phones are already connected. Remove one first.' };
  if (!was.id) {
    // Left over from a try that was not finished.
    const { data: all } = await sb.auth.mfa.listFactors();
    for (const f of all?.all ?? []) if (f.status === 'unverified') await sb.auth.mfa.unenroll({ factorId: f.id });
    const { data, error } = await sb.auth.mfa.enroll({ factorType: 'totp', issuer: 'CONNEX Operations', friendlyName: `Phone ${new Date().toISOString()}` });
    return error ? { err: why(error) } : { id: data.id, qr: data.totp.qr_code, key: data.totp.secret };
  }
  const code = digits(fd);
  if (code.length !== 6) return { ...was, err: 'The code has 6 numbers.' };
  const { error } = await sb.auth.mfa.challengeAndVerify({ factorId: was.id, code });
  if (error) return { ...was, err: why(error) };
  revalidatePath('/', 'layout');
  go(me.step === 'setup' ? homeOf(me.profile!.role) : '/account', 'ok', 'Your phone is connected. From now on, sign in with your password and a code.');
}

/** The second step of signing in. */
export async function enterCode(_: { err?: string }, fd: FormData): Promise<{ err?: string }> {
  const me = await half();
  const code = digits(fd);
  if (code.length !== 6) return { err: 'The code has 6 numbers.' };
  const sb = db();
  let err = BAD_CODE;
  for (const p of me.phones) {
    const { error } = await sb.auth.mfa.challengeAndVerify({ factorId: p.id, code });
    if (!error) redirect(homeOf(me.profile!.role));
    err = why(error);
  }
  return { err };
}

export async function removePhone(fd: FormData) {
  const me = await requireMe(), id = str(fd, 'id');
  if (!me.phones.some((p) => p.id === id)) go('/account', 'err', 'That phone is not connected.');
  if (me.phones.length === 1) {
    const { data } = await db().from('settings').select('value').eq('key', 'access.sign_in_code').maybeSingle();
    if ((data?.value as { everyone?: boolean } | null)?.everyone) go('/account', 'err', 'Everyone needs a code. Connect the new phone first, then remove this one.');
  }
  const { error } = await db().auth.mfa.unenroll({ factorId: id! });
  if (error) go('/account', 'err', why(error));
  revalidatePath('/', 'layout');
  go('/account', 'ok', 'Phone removed.');
}

/** A manager helps somebody who lost their phone. */
export async function resetCode(fd: FormData) {
  const me = await requireMe(), back = '/settings/users';
  if (!isManager(me.profile.role)) go('/dashboard', 'err', 'Only managers can do that.');
  const { error } = await db().rpc('reset_sign_in_code', { p_profile_id: str(fd, 'id')! });
  if (error) go(back, 'err', friendly(error));
  revalidatePath(back);
  go(back, 'ok', 'Code reset. They sign in with their password and connect the new phone.');
}

export async function requireCodes(fd: FormData) {
  const me = await requireMe(), back = '/settings/users', on = bool(fd, 'everyone');
  if (!canSetLimits(me.profile.role)) go(back, 'err', 'Only the Managing Director can change this.');
  // The one who locks the door must have the key in hand.
  if (on && !me.phones.length) go(back, 'err', 'Connect your own phone first, on the page Your account.');
  await act(fd, back, on ? 'Everyone now needs a code. Staff connect their phone at their next click.' : 'The code is optional again. People who connected a phone still use it.', async (sb) =>
    (await sb.from('settings').update({ value: { everyone: on } }).eq('key', 'access.sign_in_code').select('key').single()).error);
}
