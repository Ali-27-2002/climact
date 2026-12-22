import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { countryName } from '@/lib/country-names';
import { displayName, type kinds } from '@/lib/organization-rules';
import { loadOrganization } from '@/lib/organizations';

type Props = PageProps<'/[locale]/o/[slug]'>;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, slug } = await params;
  return { title: displayName((await loadOrganization(locale, slug)).organization, locale) };
}

export default async function OrganizationPage({ params }: Props) {
  const { locale, slug } = await params;
  const { organization, can } = await loadOrganization(locale, slug);
  if (!can('org.access')) return null;
  const t = await getTranslations('organizations');

  return (
    <section className="max-w-2xl py-10">
      <h1 className="text-3xl font-semibold">
        <bdi>{displayName(organization, locale)}</bdi>
      </h1>
      <p className="mt-3 text-muted">
        {t(`kinds.${organization.kind as (typeof kinds)[number]}`)} · {countryName(organization.country_code, locale)}
      </p>
      {organization.description && (
        <p dir="auto" className="mt-6 leading-relaxed whitespace-pre-line">
          {organization.description}
        </p>
      )}
      {organization.website && (
        <a
          href={organization.website}
          rel="noreferrer"
          className="mt-6 inline-block py-1 break-all text-river underline underline-offset-4"
        >
          <bdi>{organization.website}</bdi>
        </a>
      )}
    </section>
  );
}
