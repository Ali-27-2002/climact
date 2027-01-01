import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { OrganizationForm } from '@/components/organization-form';
import { TwoStepRule } from '@/components/two-step-rule';
import { countryOptions, zoneOptions } from '@/lib/country-names';
import { updateOrganization } from '@/lib/organization-actions';
import { loadOrganization } from '@/lib/organizations';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('organizations'))('settings.title') };
}

export default async function OrganizationSettingsPage({ params }: PageProps<'/[locale]/o/[slug]/settings'>) {
  const { locale, slug } = await params;
  const { organization, can, hasTwoStep } = await loadOrganization(locale, slug);
  if (!can('org.update')) notFound();
  const t = await getTranslations('organizations');
  return (
    <section className="max-w-md py-10">
      <h1 className="text-4xl leading-snug font-semibold">{t('settings.title')}</h1>
      <OrganizationForm
        action={updateOrganization}
        fields={['name', 'name_ar', 'kind', 'country_code', 'timezone', 'website', 'description']}
        submit={t('settings.submit')}
        countries={countryOptions(locale)}
        zones={zoneOptions(locale)}
        slug={slug}
        initial={{
          name: organization.name,
          name_ar: organization.name_ar,
          kind: organization.kind,
          country_code: organization.country_code,
          timezone: organization.timezone,
          website: organization.website,
          description: organization.description,
        }}
      />
      <TwoStepRule slug={slug} on={organization.require_mfa} ready={hasTwoStep} />
    </section>
  );
}
