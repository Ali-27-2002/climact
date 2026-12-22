import type { Metadata } from 'next';
import { getFormatter, getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { InviteForm, LeaveForm, MemberControls, RevokeForm } from '@/components/member-forms';
import { type Role, roles } from '@/lib/member-rules';
import { loadOrganization } from '@/lib/organizations';
import { requireUser } from '@/lib/supabase';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('members'))('title') };
}

type MemberRow = { user_id: string; role: Role; status: string };
type Invitation = { id: string; email: string; role: Role; expires_at: string };

export default async function MembersPage({ params }: PageProps<'/[locale]/o/[slug]/members'>) {
  const { locale, slug } = await params;
  const { organization, can } = await loadOrganization(locale, slug);
  if (!can('member.read')) notFound();
  const manage = can('member.manage');
  const { supabase, user } = await requireUser(locale);
  const org = organization.id;

  const [members, profiles, emails, invitations] = await Promise.all([
    supabase.from('organization_members').select('user_id,role,status').eq('organization_id', org).order('joined_at').returns<MemberRow[]>(),
    // Also people of the reader's other organizations; only those of this one are looked up below.
    supabase.from('profiles').select('id,full_name'),
    supabase.rpc('org_member_emails', { p_org: org }),
    supabase
      .from('organization_invitations')
      .select('id,email,role,expires_at')
      .eq('organization_id', org)
      .is('accepted_at', null)
      .is('revoked_at', null)
      .order('created_at')
      .returns<Invitation[]>(),
  ]);
  const error = members.error ?? profiles.error ?? emails.error ?? invitations.error;
  if (error) throw new Error(`members could not be read: ${error.code}`);
  const names = new Map(profiles.data!.map((p) => [p.id as string, p.full_name as string]));
  const addresses = new Map((emails.data as { user_id: string; email: string }[]).map((e) => [e.user_id, e.email]));

  const t = await getTranslations('members');
  const format = await getFormatter();
  const day = (date: string) => format.dateTime(new Date(date), { dateStyle: 'medium', timeZone: organization.timezone });
  const now = new Date();

  return (
    <div className="max-w-2xl py-10">
      <h1 className="text-3xl font-semibold">{t('title')}</h1>
      <ul className="mt-8 grid gap-4">
        {members.data!.map(({ user_id, role, status }) => {
          const name = names.get(user_id) || t('noName');
          const own = user_id === user.id;
          return (
            <li key={user_id} className="rounded-lg border border-line bg-surface p-5">
              <p className="font-semibold">
                <bdi>{name}</bdi> {own && <span className="font-normal text-muted">({t('you')})</span>}
              </p>
              {addresses.has(user_id) && (
                <p className="break-all text-muted">
                  <bdi>{addresses.get(user_id)}</bdi>
                </p>
              )}
              <p className="mt-1">
                {t(`roles.${role}`)}
                {status === 'suspended' && <strong className="text-alarm"> · {t('suspended')}</strong>}
              </p>
              {own ? (
                <LeaveForm slug={slug} />
              ) : (
                manage &&
                (role !== 'owner' || can('owner.manage')) && (
                  <MemberControls
                    slug={slug}
                    name={name}
                    member={{ id: user_id, role, suspended: status === 'suspended' }}
                    canOwn={can('owner.manage')}
                  />
                )
              )}
            </li>
          );
        })}
      </ul>

      <details className="mt-6">
        <summary className="cursor-pointer py-2 text-river">{t('rolesTitle')}</summary>
        <dl className="mt-2 grid gap-3 leading-relaxed">
          {roles.map((role) => (
            <div key={role}>
              <dt className="font-semibold">{t(`roles.${role}`)}</dt>
              <dd className="text-muted">{t(`rolesText.${role}`)}</dd>
            </div>
          ))}
        </dl>
      </details>

      {manage && (
        <>
          <section className="mt-12 border-t border-line pt-8">
            <h2 className="text-xl font-semibold">{t('inviteTitle')}</h2>
            <p className="mt-3 leading-relaxed text-muted">{t('inviteText')}</p>
            <InviteForm slug={slug} />
          </section>
          {invitations.data!.length > 0 && (
            <section className="mt-12 border-t border-line pt-8">
              <h2 className="text-xl font-semibold">{t('open')}</h2>
              <ul className="mt-4 grid gap-4">
                {invitations.data!.map(({ id, email, role, expires_at }) => (
                  <li key={id} className="flex flex-wrap items-center justify-between gap-x-5">
                    <div>
                      <p className="break-all">
                        <bdi>{email}</bdi>
                      </p>
                      <p className="text-muted">
                        {t(`roles.${role}`)} · {t(new Date(expires_at) < now ? 'expired' : 'validUntil', { date: day(expires_at) })}
                      </p>
                    </div>
                    <RevokeForm id={id} email={email} />
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}
