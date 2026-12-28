'use client';

import { labelIn, mostOptions, mostQuestions } from '@climact/forms';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { Link } from '@/i18n/routing';
import { cleanFileName } from '@/lib/document-rules';
import { importForm } from '@/lib/form-actions';
import { type FormNameField, formNameFields, type ImportedForm } from '@/lib/form-rules';
import { changed, leftOut, readXlsForm, type XlsForm } from '@/lib/xlsform';
import { readWorkbook } from '@/lib/xlsx';

const mostBytes = 5 * 1024 * 1024;
const box = 'w-full min-w-0 rounded-md border border-muted bg-surface px-3 py-3 text-start aria-[invalid=true]:border-alarm';
const warning = 'border-s-4 border-alarm ps-4 leading-relaxed';

/** Reads the workbook in the browser and shows what will be different; the site gets only the questions, once the person agrees. */
export function XlsFormImport({ slug, project }: { slug: string; project: string }) {
  const t = useTranslations('xlsform');
  const f = useTranslations('forms');
  const locale = useLocale();
  const [found, setFound] = useState<XlsForm>();
  const [refused, setRefused] = useState<'old' | 'unreadable' | 'tooLarge'>();
  const [names, setNames] = useState<Record<FormNameField, string>>({ name: '', name_ar: '' });
  const [step, setStep] = useState<'choosing' | 'reading' | 'sending' | 'done'>('choosing');
  const [result, setResult] = useState<Omit<ImportedForm, 'problem'> & { problem?: ImportedForm['problem'] | 'interrupted' }>({});
  const end = useRef<HTMLDivElement>(null);
  const problem = refused ?? found?.problem;
  useEffect(() => {
    if (step === 'done') end.current?.focus();
  }, [step]);

  async function choose(file: File | undefined) {
    setFound(undefined);
    setRefused(undefined);
    setResult({});
    setStep('choosing');
    if (!file) return;
    const name = cleanFileName(file.name);
    if (/\.xls$/i.test(name)) return setRefused('old');
    if (file.size > mostBytes) return setRefused('tooLarge');
    setStep('reading');
    const sheets = await file.arrayBuffer().then((data) => readWorkbook(new Uint8Array(data)), () => undefined);
    setStep('choosing');
    if (!sheets) return setRefused('unreadable');
    const form = readXlsForm(sheets);
    const title = (form.title || name.replace(/\.xlsx$/i, '')).slice(0, 300);
    setNames({ name: title, name_ar: /[\u0600-\u06ff]/.test(title) ? title : '' });
    setFound(form);
  }
  async function send() {
    if (!found) return;
    setStep('sending');
    const data = new FormData();
    const fields = { locale, slug, project, ...names, definition: JSON.stringify(found.definition), ...(result.form ? { form: result.form } : {}) };
    for (const [name, value] of Object.entries(fields)) data.set(name, value);
    try {
      const answer = await importForm(data);
      setResult(answer);
      setStep(answer.problem || answer.fields ? 'choosing' : 'done');
    } catch {
      setResult({ form: result.form, problem: 'interrupted' });
      setStep('choosing');
    }
  }

  const notes = (title: string, kinds: readonly (keyof XlsForm['notes'])[]) =>
    kinds.some((kind) => found?.notes[kind]) && (
      <section className="border-s-4 border-reed ps-4">
        <h2 className="text-xl font-semibold">{title}</h2>
        <dl className="mt-3 grid gap-4">
          {kinds.map((kind) => {
            const list = found?.notes[kind];
            return (
              list && (
                <div key={kind}>
                  <dt className="leading-relaxed">
                    {t(`notes.${kind}`, { options: mostOptions })}: <span className="text-muted">({list.length})</span>
                  </dt>
                  {list.map((text, index) => (
                    <dd key={index} className="mt-1 ms-4 text-muted wrap-anywhere">
                      <bdi>{text}</bdi>
                    </dd>
                  ))}
                </div>
              )
            );
          })}
        </dl>
      </section>
    );
  const busy = step === 'reading' || step === 'sending';
  const usable = found && !found.problem;

  return (
    <div className="mt-8 grid gap-8">
      {step === 'done' ? (
        <div ref={end} tabIndex={-1} className="rounded-lg border border-line bg-surface p-5">
          <p className="font-semibold">{t('done')}</p>
          <p className="mt-2 leading-relaxed">{t('keep')}</p>
          <p className="mt-3">
            <Link
              href={`/o/${slug}/projects/${project}/forms/${result.form}`}
              target="_blank"
              className="inline-block py-2 font-semibold text-river underline underline-offset-4"
            >
              {t('open')}
            </Link>
          </p>
          <button type="button" onClick={() => void choose(undefined)} className="cursor-pointer py-2 text-river underline underline-offset-4">
            {t('again')}
          </button>
        </div>
      ) : (
        <div className="grid gap-2">
          <label htmlFor="xlsform-file" className="font-semibold">
            {t('choose')}
          </label>
          <input
            id="xlsform-file"
            type="file"
            accept=".xlsx,.xls"
            disabled={busy}
            onChange={(event) => void choose(event.target.files?.[0])}
            className="w-full min-w-0 rounded-md border border-muted bg-surface px-3 py-3"
          />
        </div>
      )}
      {step === 'reading' && <p role="status">{t('reading')}</p>}
      {problem && (
        <p role="alert" className={warning}>
          {t(`fileProblems.${problem}`, { most: mostQuestions })}
        </p>
      )}
      {usable && (
        <>
          <p className={warning}>{t('personal')}</p>
          <details>
            <summary className="cursor-pointer py-2 font-semibold text-river">{t('found', { count: found.definition.questions.length })}</summary>
            <ol className="mt-2 list-decimal ps-8">
              {found.definition.questions.map((q) => (
                <li key={q.key} className="py-1 wrap-anywhere">
                  <bdi>{labelIn(q.label, locale)}</bdi> <span className="text-muted">· {f(`types.${q.type}`)}</span>
                </li>
              ))}
            </ol>
          </details>
        </>
      )}
      {found && notes(t('left'), leftOut)}
      {usable && notes(t('changed'), changed)}
      {usable && (
        <div className="grid gap-3 leading-relaxed text-muted">
          {!Object.keys(found.notes).length && <p>{t('nothing')}</p>}
          {found.languages.length > 0 && <p className="wrap-anywhere">{t('languages', { list: found.languages.join(' · ') })}</p>}
          <p>{t('always')}</p>
        </div>
      )}
      {usable && step !== 'done' && (
        <form
          noValidate
          className="grid gap-5"
          onSubmit={(event) => {
            event.preventDefault();
            void send();
          }}
        >
          {formNameFields.map((name) => {
            const invalid = result.fields?.includes(name) ?? false;
            return (
              <div key={name} className="grid gap-2">
                <label htmlFor={name} className="font-semibold">
                  {f(`fields.${name}`)}
                  {name === 'name_ar' && <span className="font-normal text-muted"> ({f('optional')})</span>}
                </label>
                <input
                  id={name}
                  dir="auto"
                  autoComplete="off"
                  required={name === 'name'}
                  value={names[name]}
                  onChange={(event) => setNames({ ...names, [name]: event.target.value })}
                  aria-invalid={invalid}
                  aria-describedby={invalid ? `${name}-note` : undefined}
                  className={box}
                />
                {invalid && (
                  <p id={`${name}-note`} className="text-alarm">
                    {f(`invalid.${name}`)}
                  </p>
                )}
              </div>
            );
          })}
          {result.problem && (
            <p role="alert" className={warning}>
              {t(`problems.${result.problem}`)}
            </p>
          )}
          <button
            disabled={busy}
            className="w-fit cursor-pointer rounded-md bg-river px-5 py-3 font-semibold text-ground disabled:cursor-wait disabled:opacity-70"
          >
            {t(step === 'sending' ? 'creating' : 'create')}
          </button>
        </form>
      )}
    </div>
  );
}
