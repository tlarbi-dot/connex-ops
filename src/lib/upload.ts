'use client';
import { createBrowserClient } from '@supabase/ssr';

export const MAX_MB = 20;
/** What the server is told about a file that is already in storage. */
export interface Uploaded { path: string; name: string; size: number; sha256: string }

export async function sha256(file: File) {
  const h = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Sends a file straight to the private documents store as the signed-in user, so large scans do not pass through the website. */
export async function uploadFile(file: File, folder = 'general', hash?: string): Promise<Uploaded> {
  if (file.size > MAX_MB * 1048576) throw new Error(`Files must be under ${MAX_MB} MB. This one is ${(file.size / 1048576).toFixed(0)} MB.`);
  const sb = createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!);
  const path = `${folder}/${crypto.randomUUID()}-${file.name.replace(/[^\w.\-]+/g, '_').slice(-80)}`;
  const { error } = await sb.storage.from('documents').upload(path, file, { contentType: file.type || 'application/octet-stream' });
  if (error) throw new Error(/row-level|unauthorized|jwt/i.test(error.message) ? 'You are signed out or may not upload. Sign in again.' : 'The upload did not go through. Check the internet connection and try again.');
  return { path, name: file.name, size: file.size, sha256: hash ?? await sha256(file) };
}
