'use server';

import { hasLocale } from 'next-intl';
import { redirect } from 'next/navigation';
import type { z } from 'zod';
import { routing } from '@/i18n/routing';
import { type Field, forms, type FormState, problemOf, revealsAccount, safeNext } from './auth-rules';
import { env } from './env';
import { supabaseServer } from './supabase';

const localeOf = (form: FormData) => {
  const locale = form.get('locale');
  return hasLocale(routing.locales, locale) ? locale : routing.defaultLocale;
};

const emailLink = (next: string) => `${env().SITE_URL}/auth/callback?next=${encodeURIComponent(next)}`;
const nextOf = (form: FormData) => safeNext(form.get('next'), `/${localeOf(form)}/account`);

function read<T extends z.ZodType>(schema: T, form: FormData): { data: z.infer<T> } | { state: FormState } {
  const input = Object.fromEntries(form);
  const parsed = schema.safeParse(input);
  if (parsed.success) return { data: parsed.data };
  const fields = [...new Set(parsed.error.issues.map((issue) => issue.path[0] as Field))];
  return { state: { status: 'error', fields, values: kept(form) } };
}

// Typed values come back after an error; the password never does.
const kept = (form: FormData) => ({
  email: String(form.get('email') ?? ''),
  fullName: String(form.get('fullName') ?? ''),
});

function failed(step: string, error: { code?: string; status?: number }, form: FormData): FormState {
  const problem = problemOf(error);
  if (problem === 'unavailable') console.error(JSON.stringify({ event: 'auth_failed', step, code: error.code, status: error.status }));
  return { status: 'error', problem, values: kept(form) };
}

export async function signIn(_: FormState, form: FormData): Promise<FormState> {
  const input = read(forms.signIn, form);
  if ('state' in input) return input.state;
  const supabase = await supabaseServer();
  const { error } = await supabase.auth.signInWithPassword(input.data);
  if (error) return failed('sign_in', error, form);
  redirect(nextOf(form));
}

export async function signUp(_: FormState, form: FormData): Promise<FormState> {
  const input = read(forms.signUp, form);
  if ('state' in input) return input.state;
  const locale = localeOf(form);
  const { fullName, ...credentials } = input.data;
  const supabase = await supabaseServer();
  const { error } = await supabase.auth.signUp({
    ...credentials,
    options: { data: { full_name: fullName, locale }, emailRedirectTo: emailLink(nextOf(form)) },
  });
  if (error && !revealsAccount(error)) return failed('sign_up', error, form);
  return { status: 'sent' };
}

export async function requestReset(_: FormState, form: FormData): Promise<FormState> {
  const input = read(forms.forgot, form);
  if ('state' in input) return input.state;
  const supabase = await supabaseServer();
  const { error } = await supabase.auth.resetPasswordForEmail(input.data.email, {
    redirectTo: emailLink(`/${localeOf(form)}/reset-password`),
  });
  if (error && !revealsAccount(error)) return failed('request_reset', error, form);
  return { status: 'sent' };
}

export async function setPassword(_: FormState, form: FormData): Promise<FormState> {
  const input = read(forms.reset, form);
  if ('state' in input) return input.state;
  const supabase = await supabaseServer();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return { status: 'error', problem: 'linkExpired' };
  const { error } = await supabase.auth.updateUser({ password: input.data.password });
  if (error) return failed('set_password', error, form);
  // Whoever knew the old password is signed out everywhere else.
  const others = await supabase.auth.signOut({ scope: 'others' });
  if (others.error) return failed('sign_out_others', others.error, form);
  redirect(`/${localeOf(form)}/account`);
}

export async function signOut(form: FormData) {
  const supabase = await supabaseServer();
  await supabase.auth.signOut({ scope: 'local' });
  redirect(`/${localeOf(form)}/sign-in`);
}
