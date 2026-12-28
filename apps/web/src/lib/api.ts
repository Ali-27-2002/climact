import type { ApiProblem } from '@climact/core';
import { createClient, isAuthRetryableFetchError, type SupabaseClient } from '@supabase/supabase-js';
import { getTranslations } from 'next-intl/server';
import { env } from './env';
import { describeError, log, requestIdHeader } from './log';

const statuses: Record<ApiProblem, number> = { signIn: 401, secondStep: 403, notFound: 404, updateApp: 426, unavailable: 503 };
class Refusal extends Error {
  constructor(readonly code: ApiProblem) {
    super(code);
  }
}
export const refuse = (code: ApiProblem): never => {
  throw new Refusal(code);
};

/**
 * Who asks, from the access token the phone sends. Cookies are not looked at, so another website cannot make a visitor's
 * browser ask here. Everything is read as this person; the database decides what they may see.
 */
async function caller(request: Request) {
  const token = request.headers.get('authorization')?.match(/^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/)?.[1] ?? refuse('signIn');
  const { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } = env();
  const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  // Asks the auth server, so a session that was ended elsewhere ends here at once.
  const { data, error } = await supabase.auth.getUser(token);
  if (error && (isAuthRetryableFetchError(error) || (error.status ?? 500) >= 429)) throw new Error(`sign-in service did not answer: ${error.status}`);
  if (!data.user) return refuse('signIn');
  // The auth server has just accepted this token, so what is written in it holds.
  const { aal } = JSON.parse(Buffer.from(token.split('.')[1]!, 'base64url').toString()) as { aal?: string };
  const secondStepUsed = aal === 'aal2';
  if (!secondStepUsed && data.user.factors?.some(({ status }) => status === 'verified')) return refuse('secondStep');
  return { supabase, secondStepUsed };
}

/** Runs one request of the phone and turns whatever goes wrong into an answer it understands. */
export async function answer(request: Request, work: (caller: { supabase: SupabaseClient; secondStepUsed: boolean }) => Promise<object>) {
  const requestId = crypto.randomUUID();
  // Never kept outside the encrypted database: phones save ordinary answers to a file of their own.
  const headers = { 'Cache-Control': 'private, no-store', [requestIdHeader]: requestId };
  try {
    return Response.json(await work(await caller(request)), { headers });
  } catch (error) {
    const code = error instanceof Refusal ? error.code : 'unavailable';
    if (!(error instanceof Refusal)) log('api_error', { requestId, method: request.method, ...describeError(error) });
    const locale = request.headers.get('accept-language')?.startsWith('en') ? 'en' : 'ar';
    const title = (await getTranslations({ locale, namespace: 'api' }))(code);
    const status = statuses[code];
    return Response.json({ code, title, status, requestId }, { status, headers: { ...headers, 'Content-Type': 'application/problem+json' } });
  }
}
