'use client';

import { type AnswerProblem, answerProblems, type Answers, type Definition, labelIn, visibleQuestions } from '@climact/forms';
import { useLocale, useTranslations } from 'next-intl';
import { useId, useState } from 'react';

const box = 'w-full min-w-0 rounded-md border border-muted bg-surface px-3 py-3 text-start aria-[invalid=true]:border-alarm';

type Props = {
  definition: Definition;
  answers: Answers;
  onAnswer: (question: string, answer: string | string[]) => void;
  problems: Record<string, AnswerProblem>;
};

/** The questions as the person in the field sees them. */
export function FormFields({ definition, answers, onAnswer, problems }: Props) {
  const t = useTranslations('forms');
  const locale = useLocale();
  const prefix = useId();
  return visibleQuestions(definition, answers).map((q) => {
    const id = `${prefix}${q.key}`;
    const problem = problems[q.key];
    const answer = answers[q.key];
    const chosen = [answer ?? []].flat();
    const title = (
      <>
        <bdi>{labelIn(q.label, locale) || t('unnamed')}</bdi>
        {!q.required && <span className="font-normal text-muted"> ({t('optional')})</span>}
      </>
    );
    const note = problem && (
      <p id={`${id}-note`} className="text-alarm">
        {t(`answer.${problem}`)}
        {problem === 'limits' && q.min && <> {t('answer.min', { limit: q.min })}</>}
        {problem === 'limits' && q.max && <> {t('answer.max', { limit: q.max })}</>}
      </p>
    );
    if (q.type === 'single' || q.type === 'multiple')
      return (
        <fieldset key={q.key} aria-describedby={problem && `${id}-note`} className="grid min-w-0 gap-2">
          <legend className="mb-2 font-semibold wrap-anywhere">{title}</legend>
          {q.options.map((option) => (
            <label key={option.key} className="flex items-start gap-3 rounded-md border border-line px-3 py-3 wrap-anywhere">
              <input
                type={q.type === 'single' ? 'radio' : 'checkbox'}
                name={id}
                checked={chosen.includes(option.key)}
                onChange={({ target }) =>
                  onAnswer(
                    q.key,
                    q.type === 'single'
                      ? option.key
                      : target.checked
                        ? [...chosen, option.key]
                        : chosen.filter((key) => key !== option.key),
                  )
                }
                className="mt-1 size-5 shrink-0 accent-river"
              />
              <bdi className="min-w-0">{labelIn(option.label, locale) || t('unnamed')}</bdi>
            </label>
          ))}
          {note}
        </fieldset>
      );
    if (q.type === 'location' || q.type === 'photo')
      return (
        <div key={q.key} className="grid gap-2">
          <p className="font-semibold wrap-anywhere">{title}</p>
          <p className="rounded-md border border-dashed border-muted px-3 py-3 text-muted">{t(`later.${q.type}`)}</p>
        </div>
      );
    return (
      <div key={q.key} className="grid gap-2">
        <label htmlFor={id} className="font-semibold wrap-anywhere">
          {title}
        </label>
        <input
          id={id}
          type={q.type === 'date' ? 'date' : 'text'}
          inputMode={q.type === 'number' ? 'decimal' : undefined}
          dir={q.type === 'text' ? 'auto' : q.type === 'number' ? 'ltr' : undefined}
          autoComplete="off"
          value={chosen[0] ?? ''}
          onChange={({ target }) => onAnswer(q.key, target.value)}
          aria-invalid={!!problem}
          aria-describedby={problem && `${id}-note`}
          className={box}
        />
        {note}
      </div>
    );
  });
}

/** Lets someone try a form. Nothing they enter leaves the page. */
export function FormPreview({ definition }: { definition: Definition }) {
  const t = useTranslations('forms');
  const [answers, setAnswers] = useState<Answers>({});
  const [checked, setChecked] = useState(false);
  const problems = checked ? answerProblems(definition, answers) : {};
  if (!definition.questions.length) return <p className="mt-6 text-muted">{t('noQuestions')}</p>;
  return (
    <div className="mt-6 grid gap-6 rounded-lg border border-line bg-surface p-5">
      <p className="leading-relaxed text-muted">{t('previewText')}</p>
      <FormFields
        definition={definition}
        answers={answers}
        onAnswer={(question, answer) => setAnswers((all) => ({ ...all, [question]: answer }))}
        problems={problems}
      />
      <button
        type="button"
        onClick={() => setChecked(true)}
        className="cursor-pointer rounded-md border border-river px-5 py-3 font-semibold text-river"
      >
        {t('check')}
      </button>
      <p role="status">{checked && t(Object.keys(problems).length ? 'checkedProblems' : 'checkedFine')}</p>
    </div>
  );
}
