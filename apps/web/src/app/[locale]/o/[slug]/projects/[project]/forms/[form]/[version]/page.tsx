import type { Metadata } from 'next';
import { getFormatter, getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { FormPreview } from '@/components/form-fields';
import { Link } from '@/i18n/routing';
import { loadForm } from '@/lib/forms';
import { displayName } from '@/lib/organization-rules';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('forms'))('view') };
}

/** A published version, exactly as it was asked. */
export default async function VersionPage({ params }: PageProps<'/[locale]/o/[slug]/projects/[project]/forms/[form]/[version]'>) {
  const { locale, slug, project, form: id, version } = await params;
  if (!/^[1-9]\d{0,5}$/.test(version)) notFound();
  const { organization, shown, definition } = await loadForm(locale, slug, project, id, Number(version));
  const t = await getTranslations('forms');
  const format = await getFormatter();
  return (
    <div className="max-w-2xl py-10">
      <Link href={`/o/${slug}/projects/${project}/forms`} className="inline-block py-2 text-river underline underline-offset-4">
        {t('title')}
      </Link>
      <h1 className="mt-3 text-3xl font-semibold wrap-anywhere">
        <bdi>{displayName({ name: shown!.name!, name_ar: shown!.name_ar }, locale)}</bdi>
      </h1>
      <p className="mt-3 text-muted">
        {t('publishedOn', {
          version: shown!.version,
          date: format.dateTime(new Date(shown!.published_at!), { dateStyle: 'long', timeZone: organization.timezone }),
        })}
      </p>
      <FormPreview definition={definition} />
    </div>
  );
}
