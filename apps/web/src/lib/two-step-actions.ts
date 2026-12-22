'use server';

import { hasLocale } from 'next-intl';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { routing } from '@/i18n/routing';
import { problemOf, readCode, safeNext, type TwoStepState } from './auth-rules';
import { currentUser, requireUser } from './supabase';

const localeOf = (form: FormData) => {
  const locale = form.get('locale');
  return hasLocale(routing.locales, locale) ? locale : routing.defaultLocale;
};

function failed(step: string, error: { code?: string; status?: number }, state: TwoStepState = {}): TwoStepState {
  const problem = problemOf(error);
  if (problem === 'unavailable') console.error(JSON.stringify({ event: 'two_step_failed', step, code: error.code, status: error.status }));
  return { ...state, problem };
}

/** First press: creates the key to scan. Second press: checks the first code, which switches it on. */
export async function setUpTwoStep(state: TwoStepState, form: FormData): Promise<TwoStepState> {
  const locale = localeOf(form);
  const { supabase, user, factor } = await requireUser(locale);
  if (factor) redirect(`/${locale}/account/two-step`);

  if (!state.enrolment) {
    // Leftovers of an earlier attempt that was not finished.
    for (const { id } of user.factors ?? []) await supabase.auth.mfa.unenroll({ factorId: id });
    const { data, error } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'CLIMACT', issuer: 'CLIMACT' });
    if (error) return failed('enrol', error);
    return { enrolment: { factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret } };
  }

  const code = readCode(form.get('code'));
  if (!code) return { ...state, problem: 'code' };
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: state.enrolment.factorId, code });
  if (error) return failed('confirm', error, state);
  redirect(`/${locale}/account/two-step`);
}

export async function passTwoStep(_: TwoStepState, form: FormData): Promise<TwoStepState> {
  const locale = localeOf(form);
  const current = await currentUser();
  if (!current) redirect(`/${locale}/sign-in`);
  if (current.factor) {
    const code = readCode(form.get('code'));
    if (!code) return { problem: 'code' };
    const { error } = await current.supabase.auth.mfa.challengeAndVerify({ factorId: current.factor.id, code });
    if (error) return failed('pass', error);
  }
  redirect(safeNext(String(form.get('next'))));
}

/** Asks for a code again, so that an unattended screen is not enough to switch it off. */
export async function turnOffTwoStep(_: TwoStepState, form: FormData): Promise<TwoStepState> {
  const locale = localeOf(form);
  const { supabase, factor } = await requireUser(locale);
  if (factor) {
    const code = readCode(form.get('code'));
    if (!code) return { problem: 'code' };
    const check = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code });
    if (check.error) return failed('check', check.error);
    const { error } = await supabase.auth.mfa.unenroll({ factorId: factor.id });
    if (error) return failed('turn_off', error);
    await supabase.auth.refreshSession(); // drops the higher level at once instead of within the hour
  }
  redirect(`/${locale}/account/two-step`);
}

export type RuleState = { problem?: 'denied' | 'needTwoStep' | 'unavailable' };

/** Whether an organization demands two-step sign-in from everyone in it. */
export async function setTwoStepRule(_: RuleState, form: FormData): Promise<RuleState> {
  const { supabase, factor } = await requireUser(localeOf(form));
  const on = form.get('rule') === 'on';
  if (on && !factor) return { problem: 'needTwoStep' }; // would shut out the person switching it on
  const { data, error } = await supabase
    .from('organizations')
    .update({ require_mfa: on })
    .eq('slug', String(form.get('slug')))
    .select('id');
  if (error && error.code !== '42501') {
    console.error(JSON.stringify({ event: 'organization_failed', step: 'two_step_rule', code: error.code }));
    return { problem: 'unavailable' };
  }
  if (error || !data.length) return { problem: 'denied' };
  revalidatePath('/[locale]/o/[slug]', 'layout');
  return {};
}
