import { getTranslations } from 'next-intl/server';
import { NavLink } from '@/components/nav-link';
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
      <nav aria-label={t('menu')} className="bleed flex flex-wrap items-center gap-x-5 [--bleed:var(--surface)]">
        <NavLink href={`/o/${slug}`} exact>
          <bdi>{displayName(organization, locale)}</bdi>
        </NavLink>
        {can('org.access') && (
          <NavLink href={`/o/${slug}/projects`}>
            {(await getTranslations('projects'))('title')}
          </NavLink>
        )}
        {can('member.read') && (
          <NavLink href={`/o/${slug}/members`}>
            {(await getTranslations('members'))('title')}
          </NavLink>
        )}
        {can('audit.read') && (
          <NavLink href={`/o/${slug}/log`}>
            {(await getTranslations('audit'))('title')}
          </NavLink>
        )}
        {can('org.update') && (
          <NavLink href={`/o/${slug}/settings`}>
            {t('settings.title')}
          </NavLink>
        )}
        {others.length > 0 && (
          <details className="ms-auto">
            <summary className="cursor-pointer py-2">{t('switch')}</summary>
            <ul className="grid gap-1 pb-2">
              {others.map((other) => (
                <li key={other.id}>
                  {/* A plain link loads a fresh page, so nothing of the previous organization stays in memory. */}
                  <a href={`/${locale}/o/${other.slug}`} className="block py-2 link">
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
        <p role="alert" className="mt-10 notice notice-alarm">
          {organization.status !== 'active' ? (
            t('blocked.suspended')
          ) : (
            <>
              {t('blocked.mfa')}{' '}
              <Link href="/account/two-step" className="link">
                {(await getTranslations('twoStep.rule'))('setUp')}
              </Link>
            </>
          )}
        </p>
      )}
    </>
  );
}
