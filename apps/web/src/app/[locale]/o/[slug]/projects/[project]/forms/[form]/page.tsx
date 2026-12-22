import type { Metadata } from 'next';
import { getFormatter, getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { FormBuilder } from '@/components/form-builder';
import { Link } from '@/i18n/routing';
import { loadForm } from '@/lib/forms';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('forms'))('editTitle') };
}

export default async function FormPage({ params }: PageProps<'/[locale]/o/[slug]/projects/[project]/forms/[form]'>) {
  const { locale, slug, project, form: id } = await params;
  const { organization, can, form, versions, shown, definition } = await loadForm(locale, slug, project, id);
  if (!can('form.write') || form.archived_at) notFound();
  const t = await getTranslations('forms');
  const format = await getFormatter();
  const published = versions.filter(({ published_at }) => published_at);
  const list = `/o/${slug}/projects/${project}/forms`;
  return (
    <div className="max-w-2xl py-10">
      <Link href={list} className="inline-block py-2 text-river underline underline-offset-4">
        {t('title')}
      </Link>
      <h1 className="mt-3 text-3xl font-semibold">{t('editTitle')}</h1>
      <FormBuilder
        slug={slug}
        project={project}
        form={form.id}
        names={{ name: form.name, name_ar: form.name_ar ?? '' }}
        definition={definition}
        edits={shown && !shown.published_at ? shown.edits : 0}
      />
      {published.length > 0 && (
        <section className="mt-12 border-t border-line pt-8">
          <h2 className="text-xl font-semibold">{t('versions')}</h2>
          <ul className="mt-3">
            {published.map(({ version, published_at }) => (
              <li key={version}>
                <Link href={`${list}/${form.id}/${version}`} className="inline-block py-2 text-river underline underline-offset-4">
                  {t('publishedOn', {
                    version,
                    date: format.dateTime(new Date(published_at!), { dateStyle: 'long', timeZone: organization.timezone }),
                  })}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
