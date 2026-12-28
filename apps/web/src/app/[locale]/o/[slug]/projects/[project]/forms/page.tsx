import type { Metadata } from 'next';
import { getFormatter, getTranslations } from 'next-intl/server';
import { ArchiveForm } from '@/components/form-controls';
import { Link } from '@/i18n/routing';
import { loadForms } from '@/lib/forms';
import { displayName } from '@/lib/organization-rules';
import { loadWaiting } from '@/lib/submissions';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('forms'))('title') };
}

export default async function FormsPage({ params }: PageProps<'/[locale]/o/[slug]/projects/[project]/forms'>) {
  const { locale, slug, project: id } = await params;
  const { organization, project, can, forms } = await loadForms(locale, slug, id);
  const waiting = await loadWaiting(locale, project.id, can);
  const t = await getTranslations('forms');
  const s = await getTranslations('submissions');
  const d = await getTranslations('data');
  const x = await getTranslations('xlsform');
  const format = await getFormatter();
  const here = `/o/${slug}/projects/${id}`;
  const write = can('form.write');
  const active = forms.filter(({ archived_at }) => !archived_at);
  const archived = forms.filter(({ archived_at }) => archived_at);

  const list = (items: typeof forms) => (
    <ul className="mt-6 grid gap-4">
      {items.map((form) => {
        const { published, draft } = form;
        const name = displayName(form, locale);
        return (
          <li key={form.id} className="rounded-lg border border-line bg-surface p-5">
            <p className="text-lg font-semibold wrap-anywhere">
              <bdi>{name}</bdi>
            </p>
            <p className="mt-1 text-muted">
              {published
                ? t('publishedOn', {
                    version: published.version,
                    date: format.dateTime(new Date(published.published_at!), { dateStyle: 'long', timeZone: organization.timezone }),
                  })
                : t('notPublished')}
            </p>
            {published && draft && <p className="mt-1">{t('hasDraft')}</p>}
            <div className="mt-1 flex flex-wrap gap-x-6">
              {published && !form.archived_at && can('submission.create') && (
                <Link href={`${here}/forms/${form.id}/fill`} className="py-2 font-semibold text-river underline underline-offset-4">
                  {s('fill')}
                  <span className="sr-only"> {name}</span>
                </Link>
              )}
              {write && !form.archived_at && (
                <Link href={`${here}/forms/${form.id}`} className="py-2 text-river underline underline-offset-4">
                  {t('edit')}
                  <span className="sr-only"> {name}</span>
                </Link>
              )}
              {published && (
                <Link href={`${here}/forms/${form.id}/${published.version}`} className="py-2 text-river underline underline-offset-4">
                  {t('view')}
                  <span className="sr-only"> {name}</span>
                </Link>
              )}
              {published && can('submission.read_all') && (
                <Link href={`${here}/forms/${form.id}/data`} className="py-2 text-river underline underline-offset-4">
                  {d('title')}
                  <span className="sr-only"> {name}</span>
                </Link>
              )}
              {write && <ArchiveForm form={form.id} name={name} archived={!!form.archived_at} />}
            </div>
          </li>
        );
      })}
    </ul>
  );

  return (
    <div className="max-w-2xl py-10">
      <Link href={here} className="inline-block py-2 text-river underline underline-offset-4">
        <bdi>{displayName(project, locale)}</bdi>
      </Link>
      <h1 className="mt-3 text-3xl font-semibold">{t('title')}</h1>
      {write && (
        <Link href={`${here}/forms/new`} className="mt-6 inline-block rounded-md bg-river px-5 py-3 font-semibold text-ground">
          {t('new')}
        </Link>
      )}
      {write && (
        <p className="mt-4">
          <Link href={`${here}/forms/import`} className="inline-block py-2 text-river underline underline-offset-4">
            {x('title')}
          </Link>
        </p>
      )}
      <p className="mt-4">
        <Link href={`${here}/submissions`} className="inline-block py-2 text-river underline underline-offset-4">
          {s('show')}
        </Link>
      </p>
      {([['correct', 'returned'], ['review', 'submitted']] as const).map(
        ([kind, status]) =>
          waiting[kind] > 0 && (
            <p key={kind} className="mt-3 border-s-4 border-reed ps-4">
              <Link href={`${here}/submissions?status=${status}`} className="inline-block py-2 text-river underline underline-offset-4">
                {s(`waiting.${kind}`, { count: waiting[kind] })}
              </Link>
            </p>
          ),
      )}
      {active.length ? list(active) : <p className="mt-8 leading-relaxed text-muted">{t(write ? 'none' : 'nonePublished')}</p>}
      {archived.length > 0 && (
        <details className="mt-10 border-t border-line pt-6">
          <summary className="cursor-pointer py-2 text-river">{t('archived', { count: archived.length })}</summary>
          {list(archived)}
        </details>
      )}
    </div>
  );
}
