import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { FillForm } from '@/components/fill-form';
import { Link } from '@/i18n/routing';
import { loadForm, newestPublished } from '@/lib/forms';
import { displayName } from '@/lib/organization-rules';
import { loadSiteChoices } from '@/lib/submissions';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('submissions'))('fill') };
}

/** Always the newest published version. */
export default async function FillPage({ params }: PageProps<'/[locale]/o/[slug]/projects/[project]/forms/[form]/fill'>) {
  const { locale, slug, project: id, form: formId } = await params;
  const { project, can, form, shown, definition } = await loadForm(locale, slug, id, formId, newestPublished);
  if (!can('submission.create') || form.archived_at) notFound();
  const sites = await loadSiteChoices(locale, project.id);
  const t = await getTranslations('forms');
  return (
    <div className="max-w-2xl py-10">
      <Link href={`/o/${slug}/projects/${id}/forms`} className="inline-block py-2 text-river underline underline-offset-4">
        {t('title')}
      </Link>
      <h1 className="mt-3 text-3xl font-semibold wrap-anywhere">
        <bdi>{displayName({ name: shown!.name!, name_ar: shown!.name_ar }, locale)}</bdi>
      </h1>
      <FillForm
        slug={slug}
        project={project.id}
        version={shown!.id}
        definition={definition}
        sites={sites}
      />
    </div>
  );
}
