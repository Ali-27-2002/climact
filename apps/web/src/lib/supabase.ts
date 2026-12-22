import { createServerClient, type CookieMethodsServer } from '@supabase/ssr';
import { isAuthRetryableFetchError } from '@supabase/supabase-js';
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

/** Asks the auth server, so a revoked session ends at once. "factor" is the person's authenticator app, if set up. */
export async function currentUser() {
  const supabase = await supabaseServer();
  const { data, error } = await supabase.auth.getUser();
  // Unreachable is not the same as signed out.
  if (isAuthRetryableFetchError(error)) throw new Error(`sign-in service did not answer: ${error.status}`);
  if (!data.user) return null;
  const factor = data.user.factors?.find(({ status }) => status === 'verified');
  const secondStepDone = !factor || (await supabase.auth.getClaims()).data?.claims.aal === 'aal2';
  return { supabase, user: data.user, factor, secondStepDone };
}

/** For pages behind sign-in. */
export async function requireUser(locale: string, page = 'account') {
  const current = await currentUser();
  if (!current) redirect(`/${locale}/sign-in`);
  if (!current.secondStepDone) redirect(`/${locale}/two-step?next=${encodeURIComponent(`/${locale}/${page}`)}`);
  return current;
}

export async function redirectIfSignedIn(next: string) {
  if (await currentUser()) redirect(next);
}
