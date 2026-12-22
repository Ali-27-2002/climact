'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useActionState, useMemo, useState } from 'react';
import { type Position, readDegrees, readShape, type Shape, type ShapeProblem, type SiteField, type SiteFormState } from '@/lib/site-rules';
import { SiteMap } from './site-map';

const box = 'w-full rounded-md border border-muted bg-surface px-3 py-3 text-start aria-[invalid=true]:border-alarm';
const quiet = 'cursor-pointer py-2 text-river underline underline-offset-4 disabled:cursor-default disabled:text-muted disabled:no-underline';

const modes = ['point', 'area', 'file'] as const;
type Mode = (typeof modes)[number];
type Props = {
  action: (state: SiteFormState, form: FormData) => Promise<SiteFormState>;
  submit: string;
  slug: string;
  project: string;
  site?: string;
  initial?: { code: string; name: string; name_ar: string | null; restricted: boolean; shape: Shape };
};

/** Outlines with few corners can go on being drawn; others are only replaced by a file. */
function start(shape?: Shape): { mode: Mode; corners: Position[]; at: [string, string]; file?: Shape } {
  if (!shape) return { mode: 'point', corners: [], at: ['', ''] };
  if (shape.type === 'Point') return { mode: 'point', corners: [], at: [String(shape.coordinates[1]), String(shape.coordinates[0])] };
  const [ring] = shape.coordinates;
  if (shape.type === 'Polygon' && shape.coordinates.length === 1 && ring!.length <= 100)
    return { mode: 'area', corners: (ring as Position[]).slice(0, -1), at: ['', ''] };
  return { mode: 'file', corners: [], at: ['', ''], file: shape };
}

export function SiteForm({ action, submit, slug, project, site, initial }: Props) {
  const t = useTranslations('sites');
  const locale = useLocale();
  const [state, formAction, pending] = useActionState(action, { status: 'idle' });
  const [begin] = useState(() => start(initial?.shape));
  const [mode, setMode] = useState<Mode>(begin.mode);
  const [[latitude, longitude], setAt] = useState(begin.at);
  const [corners, setCorners] = useState(begin.corners);
  const [file, setFile] = useState<{ shape?: Shape; problem?: ShapeProblem }>({ shape: begin.file });

  const typed = useMemo<Position | null>(() => {
    const [y, x] = [readDegrees(latitude, 90), readDegrees(longitude, 180)];
    return x === null || y === null ? null : [x, y];
  }, [latitude, longitude]);
  const shape = useMemo<Shape | undefined>(() => {
    if (mode === 'point') return typed ? { type: 'Point', coordinates: typed } : undefined;
    if (mode === 'area') return corners.length > 2 ? { type: 'Polygon', coordinates: [[...corners, corners[0]!]] } : undefined;
    return file.shape;
  }, [mode, typed, corners, file]);
  const shown = useMemo(() => (shape ? [{ name: '', restricted: false, shape }] : []), [shape]);
  const drawn = useMemo(() => (mode === 'area' ? corners : []), [mode, corners]);
  const geom = shape ? JSON.stringify(shape) : '';
  // A refusal is about the shape that was sent, not about the one chosen since.
  const [sent, setSent] = useState<string>();
  const problem = mode === 'file' && file.problem ? file.problem : geom === sent ? state.shape : undefined;

  const pick = (at: Position) => {
    if (mode === 'area') setCorners((before) => [...before, at]);
    else if (mode === 'point') setAt([String(at[1]), String(at[0])]);
  };
  const text = (name: SiteField, optional = false) => {
    const invalid = state.fields?.includes(name) ?? false;
    return (
      <div className="grid gap-2">
        <label htmlFor={name} className="font-semibold">
          {t(`fields.${name}`)}
          {optional && <span className="font-normal text-muted"> ({t('optional')})</span>}
        </label>
        <input
          id={name}
          name={name}
          type="text"
          dir="auto"
          autoComplete="off"
          required={!optional}
          aria-invalid={invalid}
          aria-describedby={invalid ? `${name}-note` : undefined}
          defaultValue={state.values?.[name] ?? initial?.[name] ?? ''}
          className={box}
        />
        {invalid && state.problem !== 'codeTaken' && (
          <p id={`${name}-note`} className="text-alarm">
            {t(`invalid.${name}`)}
          </p>
        )}
      </div>
    );
  };

  return (
    <form action={formAction} onSubmit={() => setSent(geom)} noValidate className="mt-8 grid gap-5">
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="project" value={project} />
      {site && <input type="hidden" name="site" value={site} />}
      <input type="hidden" name="geom" value={geom} />
      {state.problem && (
        <p role="alert" className="border-s-4 border-alarm ps-4 leading-relaxed">
          {t(`problems.${state.problem}`)}
        </p>
      )}
      {state.status === 'saved' && (
        <p role="status" className="border-s-4 border-reed ps-4 leading-relaxed">
          {t('saved')}
        </p>
      )}
      {text('code')}
      {text('name')}
      {text('name_ar', true)}

      <fieldset className="grid gap-4">
        <legend className="mb-2 font-semibold">{t('place')}</legend>
        <div className="flex flex-wrap gap-x-6">
          {modes.map((name) => (
            <label key={name} className="flex cursor-pointer items-center gap-2 py-2">
              <input type="radio" checked={mode === name} onChange={() => setMode(name)} className="size-5 accent-river" />
              {t(`modes.${name}`)}
            </label>
          ))}
        </div>
        <p className="leading-relaxed text-muted">{t(`help.${mode}`)}</p>
        {mode === 'file' ? (
          <div className="grid gap-2">
            <label htmlFor="shape-file" className="font-semibold">
              {t('file')}
            </label>
            <input
              id="shape-file"
              type="file"
              accept=".geojson,.json,application/geo+json,application/json"
              className={box}
              onChange={async ({ target }) => {
                const chosen = target.files?.[0];
                if (!chosen) return;
                setFile(chosen.size > 500_000 ? { problem: 'tooLarge' } : readShape(await chosen.text()));
              }}
            />
            {file.shape && <p role="status">{t(`kinds.${file.shape.type}`)}</p>}
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {(['latitude', 'longitude'] as const).map((name, i) => {
              const value = i ? longitude : latitude;
              return (
                <div key={name} className="grid gap-2">
                  <label htmlFor={name}>{t(name)}</label>
                  <input
                    id={name}
                    type="text"
                    inputMode="decimal"
                    dir="ltr"
                    autoComplete="off"
                    value={value}
                    aria-invalid={value !== '' && readDegrees(value, i ? 180 : 90) === null}
                    onChange={({ target }) => setAt(i ? [latitude, target.value] : [target.value, longitude])}
                    className={box}
                  />
                </div>
              );
            })}
          </div>
        )}
        {mode === 'area' && (
          <div className="flex flex-wrap items-center gap-x-6">
            <button
              type="button"
              disabled={!typed}
              className={quiet}
              onClick={() => {
                setCorners([...corners, typed!]);
                setAt(['', '']);
              }}
            >
              {t('addCorner')}
            </button>
            <button type="button" disabled={!corners.length} className={quiet} onClick={() => setCorners(corners.slice(0, -1))}>
              {t('undo')}
            </button>
            <button type="button" disabled={!corners.length} className={quiet} onClick={() => setCorners([])}>
              {t('clear')}
            </button>
            <p role="status">{t('corners', { count: corners.length })}</p>
          </div>
        )}
        {problem && (
          <p role="alert" className="border-s-4 border-alarm ps-4 leading-relaxed">
            {t(`shapes.${problem}`)}
          </p>
        )}
        <SiteMap sites={shown} corners={drawn} onPick={pick} />
      </fieldset>

      <div>
        <label className="flex cursor-pointer items-center gap-3 py-2 font-semibold">
          <input
            key={String(state.values?.restricted)}
            type="checkbox"
            name="restricted"
            aria-describedby="restricted-help"
            defaultChecked={state.values ? !!state.values.restricted : initial?.restricted}
            className="size-5 accent-river"
          />
          {t('restricted')}
        </label>
        <p id="restricted-help" className="leading-relaxed text-muted">
          {t('restrictedHelp')}
        </p>
      </div>
      <button
        disabled={pending}
        className="cursor-pointer rounded-md bg-river px-5 py-3 font-semibold text-ground disabled:cursor-wait disabled:opacity-70"
      >
        {submit}
      </button>
    </form>
  );
}

type ArchiveProps = Pick<Props, 'action' | 'slug' | 'project'> & { site: string; archived: boolean };

export function ArchiveSite({ action, slug, project, site, archived }: ArchiveProps) {
  const t = useTranslations('sites');
  const locale = useLocale();
  const [state, formAction, pending] = useActionState(action, { status: 'idle' });
  return (
    <form action={formAction} className="mt-12 grid justify-items-start gap-3 border-t border-line pt-8">
      {Object.entries({ locale, slug, project, site, archive: archived ? 'no' : 'yes' }).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      {state.problem && (
        <p role="alert" className="border-s-4 border-alarm ps-4 leading-relaxed">
          {t(`problems.${state.problem}`)}
        </p>
      )}
      <p className="leading-relaxed text-muted">{t(archived ? 'restoreText' : 'archiveText')}</p>
      <button disabled={pending} className={quiet}>
        {t(archived ? 'restore' : 'archive')}
      </button>
    </form>
  );
}
