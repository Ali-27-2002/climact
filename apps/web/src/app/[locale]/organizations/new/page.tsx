import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { OrganizationForm } from '@/components/organization-form';
import { countryOptions } from '@/lib/country-names';
import { createOrganization } from '@/lib/organization-actions';
import { requireUser } from '@/lib/supabase';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('organizations'))('create.title') };
}

export default async function NewOrganizationPage({ params }: PageProps<'/[locale]/organizations/new'>) {
  const { locale } = await params;
  await requireUser(locale);
  const t = await getTranslations('organizations');
  return (
    <section className="mx-auto max-w-md py-14">
      <h1 className="text-4xl leading-snug font-semibold">{t('create.title')}</h1>
      <p className="mt-4 leading-relaxed text-muted">{t('create.text')}</p>
      <OrganizationForm
        action={createOrganization}
        fields={['name', 'kind', 'country_code']}
        submit={t('create.submit')}
        countries={countryOptions(locale)}
      />
    </section>
  );
}
