'use client';

import {
  type Answer, type AnswerProblem, answerProblems, type Answers, type Definition, isPlace, labelIn, longestAnswer, mostPhotos, type Place,
  visibleQuestions,
} from '@climact/forms';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState } from 'react';
import { shrinkPhoto } from '@/lib/shrink-photo';

const box = 'w-full min-w-0 rounded-md border border-muted bg-surface px-3 py-3 text-start aria-[invalid=true]:border-alarm';

const quiet = 'cursor-pointer rounded-md border border-river px-4 py-2 font-semibold text-river disabled:cursor-wait disabled:opacity-70';

/**
 * What has been entered so far. The photos themselves are kept beside the answers, which only name them.
 * A correction begins with the answers sent before; `stored` tells where their photos are, or null for one that never arrived.
 */
export function useAnswers(before: Answers = {}, stored: Record<string, string | null> = {}) {
  const [first] = useState(before);
  const [answers, setAnswers] = useState<Answers>(first);
  const [photos, setPhotos] = useState<Record<string, Blob>>({});
  return {
    answers,
    changed: answers !== first,
    stored,
    onAnswer: (question: string, answer: Answer | ((before: Answer | undefined) => Answer)) =>
      setAnswers((all) => ({ ...all, [question]: typeof answer === 'function' ? answer(all[question]) : answer })),
    photos,
    keepPhoto: (file: Blob) => {
      const id = crypto.randomUUID();
      setPhotos((all) => ({ ...all, [id]: file }));
      return id;
    },
  };
}
type Entered = ReturnType<typeof useAnswers>;
type Props = { definition: Definition; entered: Entered; problems: Record<string, AnswerProblem> };
type FieldProps = { id: string; name: string; invalid: boolean; describedBy?: string };

function PlaceField({ id, invalid, describedBy, answer, onAnswer }: FieldProps & { answer?: Place; onAnswer: (place: Place) => void }) {
  const t = useTranslations('forms.place');
  const [state, setState] = useState<'idle' | 'searching' | 'refused' | 'failed'>('idle');
  const place = answer ?? { latitude: '', longitude: '', accuracy: '', source: 'typed' };

  function locate() {
    if (!navigator.geolocation) return setState('failed');
    setState('searching');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setState('idle');
        onAnswer({
          latitude: coords.latitude.toFixed(6),
          longitude: coords.longitude.toFixed(6),
          accuracy: String(Math.ceil(coords.accuracy)),
          source: 'device',
        });
      },
      (error) => setState(error.code === error.PERMISSION_DENIED ? 'refused' : 'failed'),
      { enableHighAccuracy: true, timeout: 30_000, maximumAge: 0 },
    );
  }
  return (
    <>
      <button type="button" onClick={locate} disabled={state === 'searching'} className={`${quiet} justify-self-start`}>
        {t(state === 'searching' ? 'searching' : 'locate')}
      </button>
      <div role="status">
        {(state === 'refused' || state === 'failed') && <p className="border-s-4 border-reed ps-4 leading-relaxed">{t(state)}</p>}
        {place.source === 'device' && <p>{t('measured', { metres: place.accuracy })}</p>}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {(['latitude', 'longitude'] as const).map((side) => (
          <div key={side} className="grid min-w-0 gap-1">
            <label htmlFor={`${id}-${side}`} className="text-muted">
              {t(side)}
            </label>
            <input
              id={`${id}-${side}`}
              inputMode="decimal"
              dir="ltr"
              autoComplete="off"
              maxLength={40}
              value={place[side]}
              // A changed figure is no longer what the device measured.
              onChange={({ target }) => onAnswer({ ...place, [side]: target.value, accuracy: '', source: 'typed' })}
              aria-invalid={invalid}
              aria-describedby={describedBy}
              className={box}
            />
          </div>
        ))}
      </div>
    </>
  );
}

function Picture({ file, alt }: { file: Blob; alt: string }) {
  const image = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const url = URL.createObjectURL(file);
    image.current!.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);
  // eslint-disable-next-line @next/next/no-img-element -- a picture held by this page, not one on a server
  return <img ref={image} alt={alt} className="w-full rounded-md border border-line" />;
}

type PhotosProps = FieldProps & { ids: string[]; entered: Entered; onAnswer: (change: (before: Answer | undefined) => Answer) => void };

function PhotosField({ id, name, invalid, describedBy, ids, entered, onAnswer }: PhotosProps) {
  const t = useTranslations('forms.photos');
  const [state, setState] = useState<'idle' | 'reading' | 'unreadable' | 'tooMany'>('idle');

  async function add(files: File[]) {
    setState('reading');
    const free = mostPhotos - ids.length;
    let result: typeof state = files.length > free ? 'tooMany' : 'idle';
    // One after the other: several large photos at once can be too much for a phone.
    for (const file of files.slice(0, free)) {
      const small = await shrinkPhoto(file);
      if (!small) result = 'unreadable';
      else {
        const added = entered.keepPhoto(small);
        onAnswer((before) => [...(Array.isArray(before) ? before : []), added]);
      }
    }
    setState(result);
  }
  return (
    <>
      {ids.length > 0 && (
        <ul className="grid grid-cols-2 gap-3">
          {ids.map((photo, index) => (
            <li key={photo} className="grid content-start gap-1">
              {entered.photos[photo] ? (
                <Picture file={entered.photos[photo]} alt={t('alt', { number: index + 1, question: name })} />
              ) : entered.stored[photo] ? (
                // eslint-disable-next-line @next/next/no-img-element -- opened for this reader alone, so no shared copy may be made
                <img
                  src={entered.stored[photo]}
                  alt={t('alt', { number: index + 1, question: name })}
                  className="w-full rounded-md border border-line"
                />
              ) : (
                <p className="border-s-4 border-alarm ps-4 leading-relaxed">{t('neverArrived', { number: index + 1 })}</p>
              )}
              <button
                type="button"
                onClick={() => onAnswer((before) => (Array.isArray(before) ? before.filter((other) => other !== photo) : []))}
                className="cursor-pointer justify-self-start py-2 text-river underline underline-offset-4"
              >
                {t('remove')}
                <span className="sr-only"> {index + 1}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {ids.length < mostPhotos && (
        <input
          id={id}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple
          aria-label={name}
          aria-invalid={invalid}
          aria-describedby={describedBy}
          disabled={state === 'reading'}
          onChange={({ target }) => {
            const files = [...(target.files ?? [])];
            target.value = '';
            if (files.length) void add(files);
          }}
          className={box}
        />
      )}
      <p className="leading-relaxed text-muted">{t('help', { most: mostPhotos })}</p>
      <p role="status" className={state === 'reading' ? '' : 'text-alarm'}>
        {state !== 'idle' && t(state, { most: mostPhotos })}
      </p>
    </>
  );
}

/** The questions as the person in the field sees them. */
export function FormFields({ definition, entered, problems }: Props) {
  const { answers, onAnswer } = entered;
  const t = useTranslations('forms');
  const locale = useLocale();
  const prefix = useId();
  return visibleQuestions(definition, answers).map((q) => {
    const id = `${prefix}${q.key}`;
    const problem = problems[q.key];
    const answer = answers[q.key];
    const chosen = isPlace(answer) ? [] : [answer ?? []].flat();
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
    if (q.type === 'location' || q.type === 'photo') {
      const field = { id, name: labelIn(q.label, locale), invalid: !!problem, describedBy: problem && `${id}-note` };
      return (
        <fieldset key={q.key} className="grid min-w-0 gap-2">
          <legend className="mb-2 font-semibold wrap-anywhere">{title}</legend>
          {q.type === 'location' ? (
            <PlaceField {...field} answer={isPlace(answer) ? answer : undefined} onAnswer={(place) => onAnswer(q.key, place)} />
          ) : (
            <PhotosField {...field} ids={chosen} entered={entered} onAnswer={(change) => onAnswer(q.key, change)} />
          )}
          {note}
        </fieldset>
      );
    }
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
          maxLength={longestAnswer}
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
  const entered = useAnswers();
  const [checked, setChecked] = useState(false);
  const problems = checked ? answerProblems(definition, entered.answers) : {};
  if (!definition.questions.length) return <p className="mt-6 text-muted">{t('noQuestions')}</p>;
  return (
    <div className="mt-6 grid gap-6 rounded-lg border border-line bg-surface p-5">
      <p className="leading-relaxed text-muted">{t('previewText')}</p>
      <FormFields definition={definition} entered={entered} problems={problems} />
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
