import { NextResponse } from 'next/server';
import { z } from 'zod';
import { logFailure } from '@/lib/log-failure';
import { requireUser } from '@/lib/supabase';

/** Shows a photo to someone who may read the answers now. The address of the file is made anew and ends after a minute. */
export async function GET(_: Request, { params }: RouteContext<'/[locale]/o/[slug]/projects/[project]/submissions/[submission]/photos/[photo]'>) {
  const { locale, submission, photo } = await params;
  const { supabase } = await requireUser(locale);
  const none = new NextResponse(null, { status: 404 });
  if (!z.uuid().safeParse(photo).success || !z.uuid().safeParse(submission).success) return none;
  const { data, error } = await supabase.from('submission_photos').select('storage_path').eq('submission_id', submission).eq('id', photo).maybeSingle();
  if (error) throw new Error(`photo could not be read: ${error.code}`);
  if (!data) return none;
  const file = await supabase.storage.from('photos').createSignedUrl(data.storage_path, 60);
  if (file.error) {
    await logFailure('submission_failed', 'photo', { code: (file.error as { statusCode?: string }).statusCode });
    return none;
  }
  const response = NextResponse.redirect(file.data.signedUrl);
  response.headers.set('Cache-Control', 'private, no-store');
  response.headers.set('Referrer-Policy', 'no-referrer');
  return response;
}
