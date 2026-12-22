import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { AcceptForm } from '@/components/member-forms';
import { Link } from '@/i18n/routing';
import type { Role } from '@/lib/member-rules';
import { displayName } from '@/lib/organization-rules';
import { currentUser, requireUser } from '@/lib/supabase';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('members'))('invitation'), robots: { index: false } };
}

type Preview = { name: string; name_ar: string | null; slug: string; role: Role };

/** Opening the link changes nothing: mail scanners open links too. Joining takes a press of the button. */
export default async function InvitePage({ params }: PageProps<'/[locale]/invite/[token]'>) {
  const { locale, token } = await params;
  const t = await getTranslations('members');
  const page = (content: React.ReactNode) => (
    <section className="mx-auto max-w-md py-14">
      <h1 className="text-3xl font-semibold">{t('invitation')}</h1>
      {content}
    </section>
  );

  if (!(await currentUser())) {
    const query = { next: `/${locale}/invite/${token}` };
    return page(
      <>
        <p className="mt-4 leading-relaxed">{t('signInFirst')}</p>
        <div className="mt-8 flex flex-wrap items-center gap-6">
          <Link href={{ pathname: '/sign-up', query }} className="rounded-md bg-river px-5 py-3 font-semibold text-ground">
            {t('newAccount')}
          </Link>
          <Link href={{ pathname: '/sign-in', query }} className="py-2 text-river underline underline-offset-4">
            {t('haveAccount')}
          </Link>
        </div>
      </>,
    );
  }

  const { supabase, user } = await requireUser(locale, `invite/${token}`);
  const { data, error } = await supabase.rpc('invitation_preview', { p_token: token });
  if (error) throw new Error(`invitation could not be read: ${error.code}`);
  const invitation = (data as Preview[])[0];
  if (!invitation)
    return page(
      <>
        <p role="alert" className="mt-6 border-s-4 border-alarm ps-4 leading-relaxed">
          {t('problems.invitation')}
        </p>
        <p className="mt-4 leading-relaxed text-muted">
          {t.rich('signedInAs', { email: () => <bdi className="break-all">{user.email}</bdi> })}
        </p>
      </>,
    );
  return page(
    <>
      <p className="mt-4 text-lg leading-relaxed">
        {t.rich('invitedTo', {
          organization: () => <bdi className="font-semibold">{displayName(invitation, locale)}</bdi>,
          role: () => <strong>{t(`roles.${invitation.role}`)}</strong>,
        })}
      </p>
      <p className="mt-2 leading-relaxed text-muted">{t(`rolesText.${invitation.role}`)}</p>
      <AcceptForm token={token} slug={invitation.slug} />
    </>,
  );
}
