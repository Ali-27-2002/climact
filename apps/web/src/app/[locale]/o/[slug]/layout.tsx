import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/routing';
import { displayName } from '@/lib/organization-rules';
import { loadOrganization, myOrganizations } from '@/lib/organizations';

export default async function OrganizationLayout({ children, params }: LayoutProps<'/[locale]/o/[slug]'>) {
  const { locale, slug } = await params;
  const { organization, can } = await loadOrganization(locale, slug);
  const others = (await myOrganizations(locale)).filter(({ id }) => id !== organization.id);
  const t = await getTranslations('organizations');

  return (
    <>
      <nav aria-label={t('menu')} className="flex flex-wrap items-center gap-x-5 border-b border-line py-3">
        <Link href={`/o/${slug}`} className="py-2 font-semibold">
          <bdi>{displayName(organization, locale)}</bdi>
        </Link>
        {can('org.access') && (
          <Link href={`/o/${slug}/projects`} className="py-2 text-river underline underline-offset-4">
            {(await getTranslations('projects'))('title')}
          </Link>
        )}
        {can('member.read') && (
          <Link href={`/o/${slug}/members`} className="py-2 text-river underline underline-offset-4">
            {(await getTranslations('members'))('title')}
          </Link>
        )}
        {can('audit.read') && (
          <Link href={`/o/${slug}/log`} className="py-2 text-river underline underline-offset-4">
            {(await getTranslations('audit'))('title')}
          </Link>
        )}
        {can('org.update') && (
          <Link href={`/o/${slug}/settings`} className="py-2 text-river underline underline-offset-4">
            {t('settings.title')}
          </Link>
        )}
        {others.length > 0 && (
          <details className="ms-auto">
            <summary className="cursor-pointer py-2">{t('switch')}</summary>
            <ul className="grid gap-1 pb-2">
              {others.map((other) => (
                <li key={other.id}>
                  {/* A plain link loads a fresh page, so nothing of the previous organization stays in memory. */}
                  <a href={`/${locale}/o/${other.slug}`} className="block py-2 text-river underline underline-offset-4">
                    <bdi>{displayName(other, locale)}</bdi>
                  </a>
                </li>
              ))}
            </ul>
          </details>
        )}
      </nav>
      {can('org.access') ? (
        children
      ) : (
        <p role="alert" className="mt-10 border-s-4 border-alarm ps-4 leading-relaxed">
          {organization.status !== 'active' ? (
            t('blocked.suspended')
          ) : (
            <>
              {t('blocked.mfa')}{' '}
              <Link href="/account/two-step" className="text-river underline underline-offset-4">
                {(await getTranslations('twoStep.rule'))('setUp')}
              </Link>
            </>
          )}
        </p>
      )}
    </>
  );
}
