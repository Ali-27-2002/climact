'use client';

import type { Definition } from '@climact/forms';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from '@/i18n/routing';
import { decodeText, readCsv } from '@/lib/csv';
import { cleanFileName } from '@/lib/document-rules';
import { importRows } from '@/lib/import-actions';
import { type ImportProblem, inParts, mostFileBytes, mostRows, readImport, withIds } from '@/lib/import-rules';
import type { DateOrder } from '@/lib/local-time';
import type { ColumnNames } from '@/lib/table-rules';

const shownProblems = 50;
const cellBox = 'border-t border-line py-2 pe-4 text-start align-top wrap-anywhere';

type Props = {
  form: string; version: string; definition: Definition; sites: { id: string; code: string }[]; names: ColumnNames[]; own: ColumnNames;
  timeZone: string; answers: string;
};
type Read = { name: string; table: string[][]; guessed: boolean };

/** Checks the file in the browser and shows what it found; nothing is sent before the person agrees. */
export function ImportForm({ form, version, answers, ...about }: Props) {
  const t = useTranslations('data.import');
  const locale = useLocale();
  // Stays with the version that was opened, even if the page is refreshed meanwhile.
  const [asked] = useState({ version, ...about });
  const [read, setRead] = useState<Read>();
  const [readAt, setReadAt] = useState(() => new Date());
  const [refused, setRefused] = useState<'unreadable' | 'tooLarge' | 'name'>();
  const [order, setOrder] = useState<DateOrder>();
  const [step, setStep] = useState<'choosing' | 'reading' | 'sending' | 'stopped' | 'done'>('choosing');
  const [progress, setProgress] = useState({ done: 0, all: 0, added: 0, known: 0 });
  const [problem, setProblem] = useState<ImportProblem>();
  const end = useRef<HTMLDivElement>(null);
  const found = useMemo(() => read && readImport(read.table, { ...asked, locale, order, now: readAt }), [read, asked, locale, order, readAt]);
  const ordered = !!read && (found?.needsOrder || !!order);

  useEffect(() => {
    if (step !== 'sending') return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [step]);
  useEffect(() => {
    if (step === 'done' || step === 'stopped') end.current?.focus();
  }, [step]);

  async function choose(file: File | undefined) {
    setRead(undefined);
    setRefused(undefined);
    setOrder(undefined);
    setProblem(undefined);
    setStep('choosing');
    if (!file) return;
    const name = cleanFileName(file.name);
    if (file.size > mostFileBytes) return setRefused('tooLarge');
    if (!name || name.length > 255) return setRefused('name');
    setStep('reading');
    try {
      const { text, guessed } = decodeText(new Uint8Array(await file.arrayBuffer()));
      const table = text.includes('\0') ? undefined : readCsv(text); // an Excel workbook, for example, is not text
      if (table) {
        setReadAt(new Date());
        setRead({ name, table, guessed });
      } else setRefused('unreadable');
    } catch {
      setRefused('unreadable');
    }
    setStep('choosing');
  }
  async function send() {
    if (!read || !found) return;
    setStep('sending');
    setProblem(undefined);
    const count = { done: 0, all: found.rows.length, added: 0, known: 0 };
    setProgress(count);
    for (const part of inParts(await withIds(form, found.rows))) {
      const data = new FormData();
      for (const [name, value] of Object.entries({ locale, version: asked.version, file: read.name, rows: JSON.stringify(part) })) data.set(name, value);
      let answer: Awaited<ReturnType<typeof importRows>>;
      try {
        answer = await importRows(data);
      } catch {
        answer = { problem: 'interrupted' };
      }
      if ('problem' in answer) {
        setProblem(answer.problem);
        return setStep('stopped');
      }
      count.done += part.length;
      count.added += answer.added;
      count.known += answer.known;
      setProgress({ ...count });
    }
    setStep('done');
  }

  if (step === 'done')
    return (
      <div ref={end} tabIndex={-1} className="mt-8 rounded-lg border border-line bg-surface p-5">
        <p className="font-semibold">{t('done', { added: progress.added })}</p>
        {progress.known > 0 && <p className="mt-2">{t('known', { count: progress.known })}</p>}
        <p className="mt-3">
          <Link href={answers} className="inline-block py-2 text-river underline underline-offset-4">
            {t('open')}
          </Link>
        </p>
        <button type="button" onClick={() => void choose(undefined)} className="cursor-pointer py-2 text-river underline underline-offset-4">
          {t('again')}
        </button>
      </div>
    );
  const busy = step === 'sending' || step === 'reading';
  return (
    <div className="mt-8 grid gap-6">
      <div className="grid gap-2">
        <label htmlFor="import-file" className="font-semibold">
          {t('choose')}
        </label>
        <input
          id="import-file"
          type="file"
          accept=".csv,.txt,text/csv"
          disabled={busy}
          onChange={(event) => void choose(event.target.files?.[0])}
          className="w-full min-w-0 rounded-md border border-muted bg-surface px-3 py-3"
        />
      </div>
      {step === 'reading' && <p role="status">{t('reading')}</p>}
      {(refused || found?.problem) && (
        <p role="alert" className="border-s-4 border-alarm ps-4 leading-relaxed wrap-anywhere">
          {t(`fileProblems.${(refused ?? found?.problem)!}`, { date: about.own.collectedAt, header: found?.about ?? '', most: mostRows })}
        </p>
      )}
      {read && found && found.columns.length > 0 && (
        <>
          {read.guessed && <p className="border-s-4 border-reed ps-4 leading-relaxed">{t('guessed')}</p>}
          <table className="w-full table-fixed border-collapse">
            <caption className="pb-2 text-start font-semibold">{t('found')}</caption>
            <thead className="text-muted">
              <tr>
                {(['column', 'means', 'sample'] as const).map((name) => (
                  <th key={name} scope="col" className="py-2 pe-4 text-start align-top font-normal">
                    {t(name)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {found.columns.map(({ header, meaning, sample }) => (
                <tr key={header}>
                  {[header, meaning, sample.length > 80 ? `${sample.slice(0, 80)}…` : sample].map((text, index) => (
                    <td key={index} className={cellBox}>
                      <bdi>{text}</bdi>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {(['unused', 'without'] as const).map(
            (kind) =>
              found[kind].length > 0 && (
                <div key={kind}>
                  <p>{t(kind)}</p>
                  <ul className="mt-1 list-disc ps-6 text-muted">
                    {found[kind].map((text, index) => (
                      <li key={index} className="wrap-anywhere">
                        <bdi>{text}</bdi>
                      </li>
                    ))}
                  </ul>
                </div>
              ),
          )}
        </>
      )}
      {ordered && (
        <fieldset disabled={busy}>
          <legend className="font-semibold">{t('order')}</legend>
          {(['day', 'month'] as const).map((one) => (
            <label key={one} className="flex min-h-11 cursor-pointer items-start gap-3 py-2">
              <input type="radio" name="order" checked={order === one} onChange={() => setOrder(one)} className="mt-1 size-5 shrink-0 accent-river" />
              <span>{t(one)}</span>
            </label>
          ))}
        </fieldset>
      )}
      {found && !found.problem && (
        <>
          {found.wrongRows > 0 && (
            <div className="border-s-4 border-alarm ps-4">
              <p className="leading-relaxed">{t('wrong', { count: found.wrongRows })}</p>
              <ul className="mt-3 grid gap-2">
                {found.wrong.slice(0, shownProblems).map(({ line, header, problem: what }, index) => (
                  <li key={index} className="wrap-anywhere">
                    {t('line', { line })} · <bdi>{header}</bdi>: {t(`problems.${what}`)}
                  </li>
                ))}
              </ul>
              {found.wrong.length > shownProblems && <p className="mt-2">{t('more', { count: found.wrong.length - shownProblems })}</p>}
            </div>
          )}
          <p className="font-semibold">{t('ready', { count: found.rows.length })}</p>
        </>
      )}
      {step === 'stopped' && problem && (
        <div ref={end} tabIndex={-1} role="alert" className="border-s-4 border-alarm ps-4 leading-relaxed">
          <p>{t(`sendProblems.${problem}`)}</p>
          {progress.done > 0 && <p className="mt-2">{t('partly', { count: progress.done })}</p>}
        </div>
      )}
      {step === 'sending' && <p role="status">{t('sending', { done: progress.done, all: progress.all })}</p>}
      {found && found.rows.length > 0 && (
        <button
          type="button"
          onClick={() => void send()}
          disabled={busy}
          className="w-fit cursor-pointer rounded-md bg-river px-5 py-3 font-semibold text-ground disabled:cursor-wait disabled:opacity-70"
        >
          {t('submit', { count: found.rows.length })}
        </button>
      )}
    </div>
  );
}
