'use server';

import { createHash, randomBytes } from 'node:crypto';
import { hasLocale } from 'next-intl';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { routing } from '@/i18n/routing';
import { env } from './env';
import { logFailure } from './log-failure';
import { inviteSchema, memberChange, memberProblem, type MemberState } from './member-rules';
import { loadOrganization } from './organizations';
import { requireUser } from './supabase';

const localeOf = (form: FormData) => {
  const locale = form.get('locale');
  return hasLocale(routing.locales, locale) ? locale : routing.defaultLocale;
};
const refresh = () => revalidatePath('/[locale]/o/[slug]', 'layout');

function failed(step: string, code: string): MemberState {
  const problem = memberProblem(code);
  if (problem === 'unavailable') void logFailure('members_failed', step, { code });
  return { problem };
}

/** Creates a link for one address. Only its hash is stored, so the link can be shown just this once. */
export async function invite(_: MemberState, form: FormData): Promise<MemberState> {
  const locale = localeOf(form);
  const typed = { email: String(form.get('email') ?? ''), role: String(form.get('role') ?? '') };
  const input = inviteSchema.safeParse(typed);
  if (!input.success) return { ...typed, problem: 'email' };
  const { supabase, user } = await requireUser(locale);
  const { organization } = await loadOrganization(locale, String(form.get('slug')));

  // A new link replaces an open one for the same address.
  const revoked = await supabase
    .from('organization_invitations')
    .update({ revoked_at: new Date().toISOString() })
    .eq('organization_id', organization.id)
    .eq('email', input.data.email)
    .is('accepted_at', null)
    .is('revoked_at', null);
  if (revoked.error) return { ...typed, ...failed('replace', revoked.error.code) };

  const token = randomBytes(32).toString('base64url');
  const { error } = await supabase.from('organization_invitations').insert({
    organization_id: organization.id,
    ...input.data,
    token_hash: createHash('sha256').update(token).digest('hex'),
    invited_by: user.id,
  });
  if (error) return { ...typed, ...failed('invite', error.code) };
  refresh();
  return { link: `${env().SITE_URL}/${locale}/invite/${token}`, email: input.data.email };
}

export async function revokeInvitation(_: MemberState, form: FormData): Promise<MemberState> {
  const { supabase } = await requireUser(localeOf(form));
  const { data, error } = await supabase
    .from('organization_invitations')
    .update({ revoked_at: new Date().toISOString() })
    .eq('id', String(form.get('id')))
    .select('id');
  if (error) return failed('revoke', error.code);
  if (!data.length) return { problem: 'denied' };
  refresh();
  return {};
}

export async function changeMember(_: MemberState, form: FormData): Promise<MemberState> {
  const locale = localeOf(form);
  const input = memberChange.safeParse(Object.fromEntries(form));
  if (!input.success) return { problem: 'unavailable' };
  const { supabase } = await requireUser(locale);
  const { organization } = await loadOrganization(locale, String(form.get('slug')));

  const members = supabase.from('organization_members');
  const change = {
    role: () => members.update({ role: input.data.role }),
    suspend: () => members.update({ status: 'suspended' }),
    activate: () => members.update({ status: 'active' }),
    remove: () => members.delete(),
  }[input.data.do];
  const { data, error } = await change()
    .eq('organization_id', organization.id)
    .eq('user_id', input.data.user)
    .select('user_id');
  if (error) return failed(input.data.do, error.code);
  if (!data.length) return { problem: 'denied' };
  refresh();
  return {};
}

export async function leaveOrganization(_: MemberState, form: FormData): Promise<MemberState> {
  const locale = localeOf(form);
  const { supabase, user } = await requireUser(locale);
  const { organization } = await loadOrganization(locale, String(form.get('slug')));
  const { error } = await supabase
    .from('organization_members')
    .delete()
    .eq('organization_id', organization.id)
    .eq('user_id', user.id);
  if (error) return failed('leave', error.code);
  redirect(`/${locale}/account`);
}

export async function acceptInvitation(_: MemberState, form: FormData): Promise<MemberState> {
  const locale = localeOf(form);
  const { supabase } = await requireUser(locale);
  const { error } = await supabase.rpc('accept_invitation', { p_token: String(form.get('token')) });
  if (error) return failed('accept', error.code);
  redirect(`/${locale}/o/${encodeURIComponent(String(form.get('slug')))}`);
}
