'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useActionState } from 'react';
import { archiveForm, createForm } from '@/lib/form-actions';
import { formNameFields } from '@/lib/form-rules';

const box = 'w-full min-w-0 rounded-md border border-muted bg-surface px-3 py-3 text-start aria-[invalid=true]:border-alarm';

export function NewForm({ slug, project }: { slug: string; project: string }) {
  const t = useTranslations('forms');
  const [state, action, pending] = useActionState(createForm, {});
  return (
    <form action={action} noValidate className="mt-8 grid gap-5">
      {Object.entries({ locale: useLocale(), slug, project }).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      {state.problem && (
        <p role="alert" className="border-s-4 border-alarm ps-4 leading-relaxed">
          {t(`problems.${state.problem}`)}
        </p>
      )}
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
              name={name}
              dir="auto"
              autoComplete="off"
              required={name === 'name'}
              defaultValue={state.values?.[name]}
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
      <button
        disabled={pending}
        className="cursor-pointer rounded-md bg-river px-5 py-3 font-semibold text-ground disabled:cursor-wait disabled:opacity-70"
      >
        {t('create')}
      </button>
    </form>
  );
}

export function ArchiveForm({ form, name, archived }: { form: string; name: string; archived: boolean }) {
  const t = useTranslations('forms');
  const [state, action, pending] = useActionState(archiveForm, {});
  return (
    <form action={action}>
      {Object.entries({ locale: useLocale(), form, archive: archived ? 'no' : 'yes' }).map(([key, value]) => (
        <input key={key} type="hidden" name={key} value={value} />
      ))}
      {state.problem && (
        <p role="alert" className="border-s-4 border-alarm ps-4 leading-relaxed">
          {t(`problems.${state.problem}`)}
        </p>
      )}
      <button disabled={pending} className="cursor-pointer py-2 text-river underline underline-offset-4 disabled:cursor-wait disabled:opacity-70">
        {t(archived ? 'restore' : 'archive')}
        <span className="sr-only"> {name}</span>
      </button>
    </form>
  );
}
