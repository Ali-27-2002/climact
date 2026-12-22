import type { CookieOptions } from '@supabase/ssr';
import createMiddleware from 'next-intl/middleware';
import type { NextRequest } from 'next/server';
import { routing } from './i18n/routing';
import { supabaseWith } from './lib/supabase';

const intl = createMiddleware(routing);

export default async function proxy(request: NextRequest) {
  const refreshed: { name: string; value: string; options: CookieOptions }[] = [];

  // Pages cannot write cookies, so an expiring session is renewed here, before the page runs.
  if (request.cookies.getAll().some(({ name }) => name.startsWith('sb-'))) {
    const supabase = supabaseWith({
      getAll: () => request.cookies.getAll(),
      setAll: (list) => {
        for (const cookie of list) {
          request.cookies.set(cookie.name, cookie.value);
          refreshed.push(cookie);
        }
      },
    });
    await supabase.auth.getClaims();
  }

  const response = intl(request);
  for (const { name, value, options } of refreshed) response.cookies.set(name, value, options);
  if (refreshed.length) response.headers.set('Cache-Control', 'private, no-store');
  return response;
}

export const config = { matcher: '/((?!api|auth|_next|_vercel|.*\\..*).*)' };
