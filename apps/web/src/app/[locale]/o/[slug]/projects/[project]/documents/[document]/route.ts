import { NextResponse } from 'next/server';
import { z } from 'zod';
import { env } from '@/lib/env';
import { logFailure } from '@/lib/log-failure';
import { requireUser } from '@/lib/supabase';

/**
 * Opens a document. The address of the file itself is made anew each time, for someone who may read it now,
 * and ends after a minute. Files come from the storage domain and are saved, never shown within this site.
 */
export async function GET(_: Request, { params }: RouteContext<'/[locale]/o/[slug]/projects/[project]/documents/[document]'>) {
  const { locale, slug, project, document } = await params;
  const { supabase } = await requireUser(locale);
  const back = () => {
    // The list explains itself, or says that there is no such page.
    const list = new URL(`/${locale}/o/${encodeURIComponent(slug)}/projects/${encodeURIComponent(project)}/documents`, env().SITE_URL);
    return NextResponse.redirect(list);
  };
  if (!z.uuid().safeParse(document).success) return back();
  const { data, error } = await supabase
    .from('documents')
    .select('name,storage_path')
    .eq('id', document)
    .maybeSingle();
  if (error) throw new Error(`document could not be read: ${error.code}`);
  if (!data) return back();
  const file = await supabase.storage.from('documents').createSignedUrl(data.storage_path, 60, { download: data.name });
  if (file.error) {
    await logFailure('document_failed', 'open', { code: (file.error as { statusCode?: string }).statusCode });
    return back();
  }
  const response = NextResponse.redirect(file.data.signedUrl);
  response.headers.set('Cache-Control', 'private, no-store');
  response.headers.set('Referrer-Policy', 'no-referrer');
  return response;
}
