'use client';

import {
  type Definition, hasLimits, hasOptions, type Label, labelIn, mostOptions, mostQuestions, numberOf, type Operator, operatorsFor,
  problemsOf, type Question, type QuestionType, questionTypes,
} from '@climact/forms';
import { useLocale, useTranslations } from 'next-intl';
import { startTransition, useActionState, useEffect, useRef, useState } from 'react';
import { saveDraft } from '@/lib/form-actions';
import { formNameFields } from '@/lib/form-rules';
import { FormPreview } from './form-fields';

const box = 'w-full min-w-0 rounded-md border border-muted bg-surface px-3 py-3 text-start aria-[invalid=true]:border-alarm';
const quiet = 'cursor-pointer rounded-md border border-river px-4 py-2 font-semibold text-river disabled:cursor-default disabled:border-line disabled:text-muted';
const languages = ['ar', 'en'] as const;

type Props = {
  slug: string;
  project: string;
  form: string;
  names: { name: string; name_ar: string };
  definition: Definition;
  edits: number;
};

export function FormBuilder({ slug, project, form, names: savedNames, definition: savedDefinition, edits }: Props) {
  const t = useTranslations('forms');
  const locale = useLocale();
  const [names, setNames] = useState(savedNames);
  const [definition, setDefinition] = useState(savedDefinition);
  // Counts changes, to know whether what is on the screen has been saved.
  const [stamp, setStamp] = useState(0);
  const [state, send, pending] = useActionState(saveDraft, { edits, saved: 0 });
  const [open, setOpen] = useState<string>();
  const [asked, setAsked] = useState(false); // publishing was tried: from then on, show what is missing
  const [preview, setPreview] = useState(false);
  const listTitle = useRef<HTMLHeadingElement>(null);
  const { questions } = definition;
  const problems = asked ? problemsOf(definition) : [];
  const unsaved = stamp !== state.saved;

  useEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unsaved]);

  const change = (next: Definition) => {
    setDefinition(next);
    setStamp(stamp + 1);
  };
  const changeQuestion = (key: string, part: Partial<Question>) =>
    change({ ...definition, questions: questions.map((q) => (q.key === key ? { ...q, ...part } : q)) });

  function add(type: QuestionType) {
    const { next } = definition;
    const options = hasOptions(type) ? [next + 1, next + 2].map((n) => ({ key: `o${n}`, label: { ar: '', en: '' } })) : [];
    const q: Question = {
      key: `q${next}`, type, label: { ar: '', en: '' }, required: false, personal: false, min: '', max: '', options, showIf: null,
    };
    change({ next: next + 1 + options.length, questions: [...questions, q] });
    setOpen(q.key);
  }
  function move(index: number, by: 1 | -1) {
    const list = [...questions];
    [list[index], list[index + by]] = [list[index + by]!, list[index]!];
    change({ ...definition, questions: list });
  }
  function submit(intent: 'save' | 'publish') {
    if (intent === 'publish') setAsked(true);
    const data = new FormData();
    for (const [name, value] of Object.entries({
      locale, slug, project, form, intent, ...names, edits: state.edits, stamp, definition: JSON.stringify(definition),
    }))
      data.set(name, String(value));
    startTransition(() => send(data));
  }
  const titleOf = (q: Question) => `${questions.indexOf(q) + 1}. ${labelIn(q.label, locale) || t('unnamed')}`;

  const labels = (id: string, label: Label, invalid: boolean, onChange: (label: Label) => void, focus = false) =>
    languages.map((language) => (
      <div key={language} className="grid min-w-0 gap-1">
        <label htmlFor={`${id}-${language}`} className="text-muted">
          {t(`in.${language}`)}
        </label>
        <input
          id={`${id}-${language}`}
          lang={language}
          dir={language === 'ar' ? 'rtl' : 'ltr'}
          autoComplete="off"
          autoFocus={focus && language === locale}
          maxLength={500}
          value={label[language]}
          onChange={({ target }) => onChange({ ...label, [language]: target.value })}
          aria-invalid={invalid}
          className={box}
        />
      </div>
    ));

  function condition(q: Question, index: number, invalid: boolean) {
    const sources = questions.slice(0, index).filter(({ type }) => operatorsFor(type).length);
    if (!sources.length && !q.showIf) return null;
    const source = sources.find(({ key }) => key === q.showIf?.question);
    const id = `${q.key}-if`;
    return (
      <fieldset className="grid min-w-0 gap-2">
        <legend className="mb-2 font-semibold">{t('showIf')}</legend>
        <select
          aria-label={t('showIfQuestion')}
          id={id}
          value={q.showIf?.question ?? ''}
          aria-invalid={invalid}
          onChange={({ target }) => {
            const chosen = sources.find(({ key }) => key === target.value);
            changeQuestion(q.key, {
              showIf: chosen
                ? { question: chosen.key, operator: operatorsFor(chosen.type)[0]!, value: chosen.options[0]?.key ?? '' }
                : null,
            });
          }}
          className={box}
        >
          <option value="">{t('always')}</option>
          {q.showIf && !source && <option value={q.showIf.question}>{t('lostQuestion')}</option>}
          {sources.map((s) => (
            <option key={s.key} value={s.key}>
              {titleOf(s)}
            </option>
          ))}
        </select>
        {q.showIf && source && (
          <div className="grid gap-2 sm:grid-cols-2">
            <select
              aria-label={t('operator')}
              value={q.showIf.operator}
              onChange={({ target }) => changeQuestion(q.key, { showIf: { ...q.showIf!, operator: target.value as Operator } })}
              className={box}
            >
              {operatorsFor(source.type).map((operator) => (
                <option key={operator} value={operator}>
                  {t(`operators.${operator}`)}
                </option>
              ))}
            </select>
            {source.type === 'number' ? (
              <input
                aria-label={t('value')}
                inputMode="decimal"
                dir="ltr"
                autoComplete="off"
                maxLength={40}
                value={q.showIf.value}
                aria-invalid={invalid && numberOf(q.showIf.value) === undefined}
                onChange={({ target }) => changeQuestion(q.key, { showIf: { ...q.showIf!, value: target.value } })}
                className={box}
              />
            ) : (
              <select
                aria-label={t('value')}
                value={q.showIf.value}
                onChange={({ target }) => changeQuestion(q.key, { showIf: { ...q.showIf!, value: target.value } })}
                className={box}
              >
                {!source.options.some(({ key }) => key === q.showIf!.value) && <option value={q.showIf.value}>{t('lostOption')}</option>}
                {source.options.map((option) => (
                  <option key={option.key} value={option.key}>
                    {labelIn(option.label, locale) || t('unnamedOption')}
                  </option>
                ))}
              </select>
            )}
          </div>
        )}
      </fieldset>
    );
  }

  function editor(q: Question, index: number) {
    const wrong = problems.filter(({ question }) => question === q.key).map(({ field }) => field);
    return (
      <li key={q.key} className="rounded-lg border border-line bg-surface">
        <details open={open === q.key} onToggle={({ currentTarget }) => {
          if (currentTarget.open) setOpen(q.key);
          else if (open === q.key) setOpen(undefined);
        }}>
          {/* Opened here and not by the browser, so that the question open before closes in the same moment. */}
          <summary
            onClick={(event) => {
              event.preventDefault();
              setOpen(open === q.key ? undefined : q.key);
            }}
            className="cursor-pointer p-5 wrap-anywhere"
          >
            <bdi className="font-semibold">{titleOf(q)}</bdi>
            <span className="text-muted">
              {' '}
              · {t(`types.${q.type}`)}
              {q.required && ` · ${t('required')}`}
              {q.personal && ` · ${t('personal')}`}
              {q.showIf && ` · ${t('conditional')}`}
            </span>
            {wrong.length > 0 && <span className="block text-alarm">{t('needsWork')}</span>}
          </summary>
          <div className="grid gap-6 border-t border-line p-5">
            {wrong.length > 0 && (
              <ul className="grid gap-1 text-alarm">
                {wrong.map((field) => (
                  <li key={field}>{t(`missing.${field}`)}</li>
                ))}
              </ul>
            )}
            <fieldset className="grid min-w-0 gap-2">
              <legend className="mb-2 font-semibold">{t('question')}</legend>
              {labels(q.key, q.label, wrong.includes('label'), (label) => changeQuestion(q.key, { label }), stamp > 0)}
            </fieldset>
            {hasOptions(q.type) && (
              <fieldset className="grid min-w-0 gap-3">
                <legend className="mb-2 font-semibold">{t('options')}</legend>
                {q.options.map((option, n) => (
                  <fieldset key={option.key} className="grid min-w-0 gap-2 rounded-md border border-line p-3 sm:grid-cols-2">
                    <legend className="px-1 text-muted">{t('option', { number: n + 1 })}</legend>
                    {labels(option.key, option.label, wrong.includes('options') && !labelIn(option.label, locale), (label) =>
                      changeQuestion(q.key, { options: q.options.map((o) => (o.key === option.key ? { ...o, label } : o)) }),
                    )}
                    <button
                      type="button"
                      onClick={() => changeQuestion(q.key, { options: q.options.filter((o) => o.key !== option.key) })}
                      className="cursor-pointer justify-self-start py-2 text-river underline underline-offset-4"
                    >
                      {t('removeOption')}
                      <span className="sr-only"> {n + 1}</span>
                    </button>
                  </fieldset>
                ))}
                <button
                  type="button"
                  disabled={q.options.length >= mostOptions}
                  onClick={() =>
                    change({
                      next: definition.next + 1,
                      questions: questions.map((other) =>
                        other.key === q.key
                          ? { ...q, options: [...q.options, { key: `o${definition.next}`, label: { ar: '', en: '' } }] }
                          : other,
                      ),
                    })
                  }
                  className={`${quiet} justify-self-start`}
                >
                  {t('addOption')}
                </button>
              </fieldset>
            )}
            {hasLimits(q.type) && (
              <fieldset className="grid min-w-0 gap-3 sm:grid-cols-2">
                <legend className="mb-2 font-semibold">
                  {t('limits')} <span className="font-normal text-muted">({t('optional')})</span>
                </legend>
                {(['min', 'max'] as const).map((side) => (
                  <div key={side} className="grid min-w-0 gap-1">
                    <label htmlFor={`${q.key}-${side}`} className="text-muted">
                      {t(q.type === 'date' ? `${side}Date` : side)}
                    </label>
                    <input
                      id={`${q.key}-${side}`}
                      type={q.type === 'date' ? 'date' : 'text'}
                      inputMode={q.type === 'date' ? undefined : 'decimal'}
                      dir={q.type === 'date' ? undefined : 'ltr'}
                      autoComplete="off"
                      maxLength={40}
                      value={q[side]}
                      onChange={({ target }) => changeQuestion(q.key, { [side]: target.value })}
                      aria-invalid={wrong.includes('limits')}
                      className={box}
                    />
                  </div>
                ))}
              </fieldset>
            )}
            {condition(q, index, wrong.includes('condition'))}
            <div className="grid gap-3">
              {(['required', 'personal'] as const).map((name) => (
                <label key={name} className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    checked={q[name]}
                    onChange={({ target }) => changeQuestion(q.key, { [name]: target.checked })}
                    className="mt-1 size-5 shrink-0 accent-river"
                  />
                  <span>
                    {t(`${name}Label`)}
                    {name === 'personal' && <span className="block leading-relaxed text-muted">{t('personalHelp')}</span>}
                  </span>
                </label>
              ))}
            </div>
            <div className="flex flex-wrap gap-3 border-t border-line pt-5">
              <button type="button" disabled={index === 0} onClick={() => move(index, -1)} className={quiet}>
                {t('moveUp')}
              </button>
              <button type="button" disabled={index === questions.length - 1} onClick={() => move(index, 1)} className={quiet}>
                {t('moveDown')}
              </button>
              <button
                type="button"
                onClick={() => {
                  change({ ...definition, questions: questions.filter(({ key }) => key !== q.key) });
                  listTitle.current?.focus();
                }}
                className="cursor-pointer rounded-md border border-alarm px-4 py-2 font-semibold text-alarm"
              >
                {t('remove')}
              </button>
            </div>
          </div>
        </details>
      </li>
    );
  }

  return (
    <div className="mt-8 grid gap-8">
      <div className="grid gap-5">
        {formNameFields.map((name) => {
          const invalid = state.fields?.includes(name) ?? false;
          return (
            <div key={name} className="grid gap-2">
              <label htmlFor={name} className="font-semibold">
                {t(`fields.${name}`)}
                {name === 'name_ar' && <span className="font-normal text-muted"> ({t('optional')})</span>}
              </label>
              <input
                id={name}
                dir="auto"
                autoComplete="off"
                value={names[name]}
                onChange={({ target }) => {
                  setNames({ ...names, [name]: target.value });
                  setStamp(stamp + 1);
                }}
                aria-invalid={invalid}
                aria-describedby={invalid ? `${name}-note` : undefined}
                className={box}
              />
              {invalid && (
                <p id={`${name}-note`} className="text-alarm">
                  {t(`invalid.${name}`)}
                </p>
              )}
            </div>
          );
        })}
      </div>

      <section>
        <h2 ref={listTitle} tabIndex={-1} className="text-xl font-semibold">
          {t('questions')}
        </h2>
        {!questions.length && <p className={`mt-3 ${problems.length ? 'text-alarm' : 'text-muted'}`}>{t('noQuestions')}</p>}
        <ol className="mt-5 grid gap-4">{questions.map(editor)}</ol>
        <h3 className="mt-8 font-semibold">{t('add')}</h3>
        <div className="mt-3 flex flex-wrap gap-3">
          {questionTypes.map((type) => (
            <button key={type} type="button" disabled={questions.length >= mostQuestions} onClick={() => add(type)} className={quiet}>
              {t(`types.${type}`)}
            </button>
          ))}
        </div>
      </section>

      <section className="border-t border-line pt-8">
        <button type="button" aria-expanded={preview} onClick={() => setPreview(!preview)} className={quiet}>
          {t(preview ? 'hidePreview' : 'preview')}
        </button>
        {preview && <FormPreview definition={definition} />}
      </section>

      <section className="grid gap-4 border-t border-line pt-8">
        {state.problem && (
          <p role="alert" className="border-s-4 border-alarm ps-4 leading-relaxed">
            {t(`problems.${state.problem}`)}
          </p>
        )}
        <p role="status">{pending ? t('saving') : unsaved ? t('unsaved') : stamp > 0 && t('saved')}</p>
        <p className="leading-relaxed text-muted">{t('publishText')}</p>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            disabled={pending}
            onClick={() => submit('save')}
            className="cursor-pointer rounded-md border border-river px-5 py-3 font-semibold text-river disabled:cursor-wait disabled:opacity-70"
          >
            {t('save')}
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={() => submit('publish')}
            className="cursor-pointer rounded-md bg-river px-5 py-3 font-semibold text-ground disabled:cursor-wait disabled:opacity-70"
          >
            {t('publish')}
          </button>
        </div>
      </section>
    </div>
  );
}
