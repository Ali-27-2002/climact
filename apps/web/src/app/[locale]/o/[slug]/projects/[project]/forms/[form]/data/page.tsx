import { labelIn } from '@climact/forms';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { ImportForm } from '@/components/import-form';
import { Link } from '@/i18n/routing';
import { countAnswers, loadFormData } from '@/lib/form-data';
import { displayName } from '@/lib/organization-rules';
import { loadSiteCodes } from '@/lib/submissions';
import { allQuestions } from '@/lib/table-rules';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('data'))('title') };
}

/** Everything about the answers to one form as files. */
export default async function FormDataPage({ params, searchParams }: PageProps<'/[locale]/o/[slug]/projects/[project]/forms/[form]/data'>) {
  const { locale, slug, project: id, form: formId } = await params;
  const { failed } = await searchParams;
  const loaded = await loadFormData(locale, slug, id, formId);
  const { organization, project, form, can, shown, definition, asked, names, own } = loaded;
  const [approved, all, sites] = await Promise.all([countAnswers(loaded, true), countAnswers(loaded, false), loadSiteCodes(locale, project.id)]);
  const t = await getTranslations('data');
  const here = `/o/${slug}/projects/${id}/forms`;
  const file = `/${locale}${here}/${formId}/data/file`;
  const personal = allQuestions(asked.map((one) => one.definition)).filter((q) => q.personal);
  const zone = organization.timezone;
  const choice = 'flex min-h-11 cursor-pointer items-start gap-3 py-2';
  const mark = 'mt-1 size-5 shrink-0 accent-river';
  return (
    <div className="max-w-2xl py-10">
      <Link href={here} className="inline-block py-2 text-river underline underline-offset-4">
        {t('forms')}
      </Link>
      <h1 className="mt-3 text-3xl font-semibold">{t('title')}</h1>
      <p className="mt-3 text-lg wrap-anywhere">
        <bdi>{displayName({ name: shown!.name!, name_ar: shown!.name_ar }, locale)}</bdi>
      </p>

      <section className="mt-10">
        <h2 className="text-xl font-semibold">{t('download.title')}</h2>
        <p className="mt-3 leading-relaxed text-muted">{t('download.text', { zone })}</p>
        {failed && (
          <p role="alert" className="mt-4 border-s-4 border-alarm ps-4 leading-relaxed">
            {t('download.failed')}
          </p>
        )}
        {/* An ordinary form: the answer is a file, and the page stays as it is. */}
        <form method="get" action={file} className="mt-5 grid gap-6">
          <fieldset>
            <legend className="font-semibold">{t('download.which')}</legend>
            {([['approved', approved], ['all', all]] as const).map(([which, count]) => (
              <label key={which} className={choice}>
                <input type="radio" name="which" value={which} defaultChecked={which === 'approved'} className={mark} />
                <span>{t(`download.${which}`, { count })}</span>
              </label>
            ))}
          </fieldset>
          <div>
            <label className={choice}>
              <input type="checkbox" name="personal" value="yes" aria-describedby="personal-help" className={mark} />
              <span>{t('download.personal')}</span>
            </label>
            <p id="personal-help" className="leading-relaxed text-muted">
              {t('download.personalHelp')}
              {personal.length > 0 && (
                <>
                  {' '}
                  {t('download.personalList')} <bdi>{personal.map((q) => labelIn(q.label, locale)).join(locale === 'ar' ? '، ' : ', ')}</bdi>
                </>
              )}
            </p>
          </div>
          <Separator t={t} choice={choice} mark={mark} />
          <div className="flex flex-wrap gap-3">
            <button name="kind" value="csv" className="cursor-pointer rounded-md bg-river px-5 py-3 font-semibold text-ground">
              {t('download.csv')}
            </button>
            <button name="kind" value="geojson" className="cursor-pointer rounded-md border border-river px-5 py-3 font-semibold text-river">
              {t('download.geojson')}
            </button>
          </div>
          <p className="leading-relaxed text-muted">{t('download.geojsonHelp')}</p>
        </form>
      </section>

      <section className="mt-14 border-t border-line pt-8">
        <h2 className="text-xl font-semibold">{t('import.title')}</h2>
        {form.archived_at || !can('submission.create') ? (
          <p className="mt-3 leading-relaxed text-muted">{t('import.archived')}</p>
        ) : (
          <>
            <p className="mt-3 leading-relaxed text-muted">{t('import.text')}</p>
            <p className="mt-3 leading-relaxed text-muted">{t('import.columns', { date: own.collectedAt, site: own.siteCode, zone })}</p>
            <form method="get" action={file} className="mt-5 grid gap-4">
              <Separator t={t} choice={choice} mark={mark} />
              <button name="kind" value="template" className="w-fit cursor-pointer rounded-md border border-river px-5 py-3 font-semibold text-river">
                {t('import.template')}
              </button>
            </form>
            <ImportForm
              form={form.id}
              version={shown!.id}
              definition={definition}
              sites={sites}
              names={names}
              own={own}
              timeZone={organization.timezone}
              answers={`/o/${slug}/projects/${id}/submissions?status=submitted`}
            />
          </>
        )}
      </section>
    </div>
  );
}

function Separator({ t, choice, mark }: { t: Awaited<ReturnType<typeof getTranslations<'data'>>>; choice: string; mark: string }) {
  return (
    <details>
      <summary className="cursor-pointer py-2 text-river">{t('separator.title')}</summary>
      <p className="mt-1 leading-relaxed text-muted">{t('separator.text')}</p>
      {(['comma', 'semicolon'] as const).map((one) => (
        <label key={one} className={choice}>
          <input type="radio" name="separator" value={one} defaultChecked={one === 'comma'} className={mark} />
          <span>{t(`separator.${one}`)}</span>
        </label>
      ))}
    </details>
  );
}
