'use client';

import { answerProblems, type Answers, cleanAnswers, type Definition, visibleQuestions } from '@climact/forms';
import { useLocale, useTranslations } from 'next-intl';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Link } from '@/i18n/routing';
import { sendFile } from '@/lib/send-file';
import { shrinkPhoto } from '@/lib/shrink-photo';
import { finishPhoto, preparePhoto, sendSubmission } from '@/lib/submission-actions';
import type { PhotoProblem, SubmissionProblem } from '@/lib/submission-rules';
import { FormFields, useAnswers } from './form-fields';

const box = 'w-full min-w-0 rounded-md border border-muted bg-surface px-3 py-3 text-start';
const main = 'cursor-pointer rounded-md bg-river px-5 py-3 font-semibold text-ground disabled:cursor-wait disabled:opacity-70';
type Where = { slug: string; project: string };

const fields = (values: Record<string, string>) => {
  const form = new FormData();
  for (const [name, value] of Object.entries(values)) form.set(name, value);
  return form;
};
async function sendPhoto(about: Where & { locale: string; submission: string; question: string; photo: string }, file: Blob): Promise<PhotoProblem | undefined> {
  try {
    const ready = await preparePhoto(fields(about));
    if ('problem' in ready) return ready.problem;
    if (!ready.url) return undefined;
    return (await sendFile(ready.url, 'image/jpeg', file)) ?? (await finishPhoto(fields(about))).problem;
  } catch {
    return 'interrupted'; // no connection to this site
  }
}

/** Answers that were returned, to begin the correction with. */
type Correction = {
  submission: string;
  revision: number;
  site: string;
  collectedAt: string;
  answers: Answers;
  photos: Record<string, string | null>;
};
type FillProps = Where & { version: string; definition: Definition; sites: { id: string; name: string }[]; correction?: Correction };

/** A fresh form after each one that was sent. */
export function FillForm(props: FillProps) {
  const [round, setRound] = useState(0);
  return <OneForm key={round} {...props} onAgain={() => setRound(round + 1)} />;
}

function OneForm({ slug, project, sites, correction, onAgain, ...asked }: FillProps & { onAgain: () => void }) {
  // Stays with the version that was opened, even if a newer one is published meanwhile.
  const [{ version, definition }] = useState(asked);
  const t = useTranslations('submissions');
  const locale = useLocale();
  const entered = useAnswers(correction?.answers, correction?.photos);
  const { answers } = entered;
  // Made once, so that sending again after a lost connection stores nothing twice.
  const [submission] = useState(() => correction?.submission ?? crypto.randomUUID());
  const collectedAt = useRef(correction?.collectedAt ?? '');
  const [site, setSite] = useState(correction?.site ?? '');
  const [tried, setTried] = useState(false);
  const [step, setStep] = useState<'filling' | 'sending' | 'photos' | 'photosLeft' | 'done'>('filling');
  const [problem, setProblem] = useState<SubmissionProblem>();
  const [photoProblem, setPhotoProblem] = useState<PhotoProblem>();
  const [progress, setProgress] = useState({ done: 0, all: 0 });
  const arrived = useRef(new Set<string>());
  const result = useRef<HTMLDivElement>(null);
  const problems = tried ? answerProblems(definition, answers) : {};
  const wrong = Object.keys(problems).length;
  const atRisk = step === 'done' ? false : step !== 'filling' || entered.changed;

  useEffect(() => {
    if (!atRisk) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [atRisk]);
  useEffect(() => {
    if (step === 'done' || step === 'photosLeft') result.current?.focus();
  }, [step]);

  async function sendPhotos() {
    const photos = visibleQuestions(definition, answers)
      .filter(({ type }) => type === 'photo')
      .flatMap(({ key }) => ((answers[key] as string[] | undefined) ?? []).map((photo) => ({ question: key, photo })))
      .filter(({ photo }) => entered.photos[photo]); // the others were sent with the first answers
    setStep('photos');
    setPhotoProblem(undefined);
    let last: PhotoProblem | undefined;
    for (const about of photos) {
      setProgress({ done: arrived.current.size, all: photos.length });
      if (arrived.current.has(about.photo)) continue;
      const failed = await sendPhoto({ slug, project, locale, submission, ...about }, entered.photos[about.photo]!);
      if (failed) last = failed;
      else arrived.current.add(about.photo);
    }
    setProgress({ done: arrived.current.size, all: photos.length });
    setPhotoProblem(last);
    setStep(last ? 'photosLeft' : 'done');
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    setTried(true);
    setProblem(undefined);
    if (Object.keys(answerProblems(definition, answers)).length) return;
    setStep('sending');
    collectedAt.current ||= new Date().toISOString();
    let failed: SubmissionProblem | undefined;
    try {
      failed = (
        await sendSubmission(
          fields({
            locale, submission, version, site,
            corrects: String(correction?.revision ?? ''),
            collected_at: collectedAt.current,
            answers: JSON.stringify(cleanAnswers(definition, answers)),
          }),
        )
      ).problem;
    } catch {
      failed = 'interrupted';
    }
    if (!failed) return sendPhotos();
    setProblem(failed);
    setStep('filling');
  }

  const detail = `/o/${slug}/projects/${project}/submissions/${submission}`;
  if (step === 'photos' || step === 'photosLeft' || step === 'done')
    return (
      <div ref={result} tabIndex={-1} className="mt-8 grid justify-items-start gap-4 rounded-lg border border-line bg-surface p-5">
        <p role="status" className="border-s-4 border-reed ps-4 leading-relaxed">
          {t(step === 'done' ? 'sent' : 'answersSent')}
        </p>
        {step === 'photos' && <p>{t('sendingPhotos', progress)}</p>}
        {step === 'photosLeft' && (
          <>
            <p role="alert" className="border-s-4 border-alarm ps-4 leading-relaxed">
              {t('photosLeft', { count: progress.all - progress.done })} {t(`photoProblems.${photoProblem!}`)}
            </p>
            <button type="button" onClick={sendPhotos} className={main}>
              {t('photosAgain')}
            </button>
          </>
        )}
        {step === 'done' && (
          <>
            {!correction && (
              <button type="button" onClick={onAgain} className={main}>
                {t('fillAgain')}
              </button>
            )}
            <Link href={detail} className="py-2 text-river underline underline-offset-4">
              {t('open')}
            </Link>
          </>
        )}
      </div>
    );

  return (
    <form onSubmit={submit} noValidate className="mt-8 grid gap-6 rounded-lg border border-line bg-surface p-5">
      {sites.length > 0 && (
        <div className="grid gap-2">
          <label htmlFor="site" className="font-semibold">
            {t('site')} <span className="font-normal text-muted">({t('optional')})</span>
          </label>
          <select id="site" value={site} onChange={({ target }) => setSite(target.value)} className={box}>
            <option value="">{t('noSite')}</option>
            {sites.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </div>
      )}
      <FormFields definition={definition} entered={entered} problems={problems} />
      {wrong > 0 && (
        <p role="alert" className="border-s-4 border-alarm ps-4 leading-relaxed">
          {t('wrong', { count: wrong })}
        </p>
      )}
      {problem && (
        <p role="alert" className="border-s-4 border-alarm ps-4 leading-relaxed">
          {t(`problems.${problem}`)}
          {(problem === 'sentBefore' || problem === 'closed') && (
            <>
              {' '}
              <Link href={detail} className="text-river underline underline-offset-4">
                {t('open')}
              </Link>
            </>
          )}
        </p>
      )}
      <button disabled={step === 'sending'} className={main}>
        {t(step === 'sending' ? 'sending' : 'send')}
      </button>
      <p className="leading-relaxed text-muted">{t('sendText')}</p>
    </form>
  );
}

/** For a photo that the answers name but that never arrived. Only its collector sees this. */
export function LatePhoto({ slug, project, submission, question, photo, number }: Where & { submission: string; question: string; photo: string; number: number }) {
  const t = useTranslations('submissions');
  const locale = useLocale();
  const router = useRouter();
  const [state, setState] = useState<'idle' | 'sending' | PhotoProblem>('idle');
  async function send(file: File | undefined) {
    if (!file) return;
    setState('sending');
    const small = await shrinkPhoto(file);
    const problem = small ? await sendPhoto({ slug, project, locale, submission, question, photo }, small) : 'unreadable';
    setState(problem ?? 'idle');
    if (!problem) router.refresh();
  }
  return (
    <div className="mt-2 grid gap-2">
      <label htmlFor={photo}>{t('late', { number })}</label>
      <input
        id={photo}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        disabled={state === 'sending'}
        onChange={({ target }) => send(target.files?.[0])}
        className={box}
      />
      <p role="status">{state !== 'idle' && t(state === 'sending' ? 'sending' : `photoProblems.${state}`)}</p>
    </div>
  );
}
