import { NextResponse, type NextRequest } from 'next/server';
import { safeNext } from '@/lib/auth-rules';
import { env } from '@/lib/env';
import { supabaseServer } from '@/lib/supabase';

// Links in emails arrive here with a code that works once, in the browser that asked for the email.
export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get('code');
  const next = safeNext(request.nextUrl.searchParams.get('next'));
  if (code) {
    const supabase = await supabaseServer();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL(next, env().SITE_URL));
  }
  // The address may be confirmed all the same: signing in then leads on to the invitation.
  const onward = next.includes('/invite/') ? `&next=${encodeURIComponent(next)}` : '';
  return NextResponse.redirect(new URL(`${next.slice(0, 3)}/sign-in?link=invalid${onward}`, env().SITE_URL));
}
