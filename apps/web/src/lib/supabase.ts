import { createServerClient, type CookieMethodsServer } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { env } from './env';

// Always acts as the signed-in person; the database decides what they may see.
export function supabaseWith(methods: CookieMethodsServer) {
  const { SITE_URL, SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } = env();
  return createServerClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    cookies: methods,
    // Page scripts never need the session, so they cannot read it.
    cookieOptions: { httpOnly: true, sameSite: 'lax', path: '/', secure: SITE_URL.startsWith('https:') },
  });
}

export async function supabaseServer() {
  const store = await cookies();
  return supabaseWith({
    getAll: () => store.getAll(),
    setAll: (list) => {
      try {
        for (const { name, value, options } of list) store.set(name, value, options);
      } catch {
        // Pages cannot write cookies; proxy.ts has already refreshed the session.
      }
    },
  });
}

/** For pages behind sign-in. Asks the auth server, so a revoked session ends at once. */
export async function requireUser(locale: string) {
  const supabase = await supabaseServer();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect(`/${locale}/sign-in`);
  return { supabase, user: data.user };
}

export async function redirectIfSignedIn(locale: string) {
  const supabase = await supabaseServer();
  const { data } = await supabase.auth.getUser();
  if (data.user) redirect(`/${locale}/account`);
}
