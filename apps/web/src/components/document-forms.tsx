'use client';

import { useLocale, useTranslations } from 'next-intl';
import { type FormEvent, useActionState, useState } from 'react';
import { changeDocument, finishDocument, prepareDocument } from '@/lib/document-actions';
import { type DocumentProblem, fileProblem, fileTypes } from '@/lib/document-rules';

const quiet = 'cursor-pointer py-2 text-river underline underline-offset-4 disabled:cursor-wait disabled:opacity-70';
const danger = 'cursor-pointer py-2 text-alarm underline underline-offset-4 disabled:cursor-wait disabled:opacity-70';

/** Sends the file straight to storage. fetch cannot tell how far it has got. */
const send = (url: string, type: string, file: File, onProgress: (percent: number) => void) =>
  new Promise<DocumentProblem | undefined>((resolve) => {
    const request = new XMLHttpRequest();
    request.open('PUT', url);
    request.setRequestHeader('content-type', type);
    request.upload.onprogress = ({ loaded, total }) => onProgress(Math.floor((loaded / total) * 100));
    request.onload = () => resolve(request.status < 300 ? undefined : request.status === 413 ? 'tooLarge' : 'unavailable');
    request.onerror = () => resolve('interrupted');
    request.send(file);
  });

/** "present" are the documents on the page: the message about a new one goes when that one is deleted. */
export function UploadForm({ slug, project, present }: { slug: string; project: string; present: string[] }) {
  const t = useTranslations('documents');
  const locale = useLocale();
  const [percent, setPercent] = useState<number>();
  const [problem, setProblem] = useState<DocumentProblem>();
  const [added, setAdded] = useState<{ id: string; name: string }>();

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const file = form.querySelector<HTMLInputElement>('#document-file')!.files?.[0];
    setAdded(undefined);
    const wrong = fileProblem(file);
    setProblem(wrong);
    if (wrong || !file) return;
    fields.set('name', file.name);
    fields.set('size', String(file.size));
    setPercent(0);
    let result: DocumentProblem | undefined;
    let id = '';
    try {
      const ready = await prepareDocument(fields);
      if ('problem' in ready) result = ready.problem;
      else {
        result = await send(ready.url, ready.type, file, setPercent);
        if (!result) {
          id = ready.id;
          fields.set('document', id);
          result = (await finishDocument(fields)).problem;
        }
      }
    } catch {
      result = 'interrupted'; // no connection to this site
    }
    setPercent(undefined);
    setProblem(result);
    if (result) return;
    setAdded({ id, name: file.name });
    form.reset();
  }

  return (
    <form onSubmit={upload} className="mt-8 grid gap-4 rounded-lg border border-line bg-surface p-5">
      {Object.entries({ locale, slug, project }).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <label htmlFor="document-file" className="font-semibold">
        {t('file')}
      </label>
      <p id="document-help" className="leading-relaxed text-muted">
        {t('help')}
      </p>
      <input
        id="document-file"
        type="file"
        accept={Object.keys(fileTypes)
          .map((ending) => `.${ending}`)
          .join()}
        aria-describedby="document-help"
        className="w-full min-w-0 rounded-md border border-muted bg-surface px-3 py-3"
      />
      <div>
        <label className="flex cursor-pointer items-center gap-3 py-2 font-semibold">
          <input type="checkbox" name="restricted" aria-describedby="document-restricted" className="size-5 accent-river" />
          {t('restricted')}
        </label>
        <p id="document-restricted" className="leading-relaxed text-muted">
          {t('restrictedHelp')}
        </p>
      </div>
      {problem && (
        <p role="alert" className="border-s-4 border-alarm ps-4 leading-relaxed">
          {t(`problems.${problem}`)}
        </p>
      )}
      {added && present.includes(added.id) && (
        <p role="status" className="border-s-4 border-reed ps-4 leading-relaxed wrap-anywhere">
          {t.rich('added', { name: () => <bdi>{added.name}</bdi> })}
        </p>
      )}
      {percent !== undefined && (
        <div className="grid gap-2">
          <progress max={100} value={percent} aria-label={t('sending')} className="w-full accent-river" />
          <p>
            {t('sending')} <bdi>{percent}%</bdi>
          </p>
        </div>
      )}
      <button
        disabled={percent !== undefined}
        className="cursor-pointer rounded-md bg-river px-5 py-3 font-semibold text-ground disabled:cursor-wait disabled:opacity-70"
      >
        {t('add')}
      </button>
    </form>
  );
}

export function DocumentControls({ document, name, restricted }: { document: string; name: string; restricted: boolean }) {
  const t = useTranslations('documents');
  const [state, action, pending] = useActionState(changeDocument, {});
  const about = <span className="sr-only"> {name}</span>;
  return (
    <form action={action} className="mt-2 grid gap-2">
      <input type="hidden" name="locale" value={useLocale()} />
      <input type="hidden" name="document" value={document} />
      {state.problem && (
        <p role="alert" className="border-s-4 border-alarm ps-4 leading-relaxed">
          {t(`problems.${state.problem}`)}
        </p>
      )}
      <div className="flex flex-wrap gap-x-5">
        <button name="do" value={restricted ? 'open' : 'restrict'} disabled={pending} className={quiet}>
          {t(restricted ? 'unrestrict' : 'restrict')}
          {about}
        </button>
        {/* Opens first, acts second, so that one stray tap removes nothing. */}
        <details>
          <summary className={danger}>
            {t('remove')}
            {about}
          </summary>
          <div className="mt-2 grid justify-items-start gap-2 border-s-4 border-alarm ps-4">
            <p className="leading-relaxed">{t('removeText')}</p>
            <button name="do" value="remove" disabled={pending} className={danger}>
              {t('removeConfirm')}
            </button>
          </div>
        </details>
      </div>
    </form>
  );
}
