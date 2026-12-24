import { NextResponse } from 'next/server';
import { requireMe } from '@/lib/auth';
import { db } from '@/lib/supabase/server';

/** Opens a stored document through a link that works for one minute. */
export async function GET(_req: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  await requireMe();
  const sb = db();
  const { data: doc } = await sb.from('documents').select('file_path').eq('id', id).maybeSingle();
  if (!doc?.file_path) return new NextResponse('No file attached', { status: 404 });
  const { data, error } = await sb.storage.from('documents').createSignedUrl(doc.file_path, 60);
  if (error) return new NextResponse('File not found', { status: 404 });
  return NextResponse.redirect(data.signedUrl);
}
