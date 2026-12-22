import { env } from '@/lib/env';
import { describeError, log } from '@/lib/log';

export const dynamic = 'force-dynamic';

/** For checking a deployment: is it configured, and does Supabase answer? Says no more than that to the outside. */
export async function GET() {
  let ok = false;
  try {
    const { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } = env();
    const reply = await fetch(new URL('/auth/v1/health', SUPABASE_URL), {
      headers: { apikey: SUPABASE_PUBLISHABLE_KEY },
      signal: AbortSignal.timeout(5000),
      cache: 'no-store',
    });
    ok = reply.ok;
    if (!ok) log('health_failed', { status: reply.status });
  } catch (error) {
    log('health_failed', describeError(error));
  }
  const version = process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? 'local';
  return Response.json({ ok, version }, { status: ok ? 200 : 503, headers: { 'Cache-Control': 'no-store' } });
}
