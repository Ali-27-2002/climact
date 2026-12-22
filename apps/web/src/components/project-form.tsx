'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useActionState } from 'react';
import { type ProjectField, projectFields, type ProjectFormState, projectStatuses } from '@/lib/project-rules';

type Props = {
  action: (state: ProjectFormState, form: FormData) => Promise<ProjectFormState>;
  submit: string;
  currencies: { code: string; name: string }[];
  slug: string;
  project?: string;
  initial?: Partial<Record<ProjectField, string | number | null>>;
};

const required: ProjectField[] = ['code', 'name', 'status', 'budget_currency'];
const box = 'w-full rounded-md border border-muted bg-surface px-3 py-3 text-start aria-[invalid=true]:border-alarm';

export function ProjectForm({ action, submit, currencies, slug, project, initial = {} }: Props) {
  const t = useTranslations('projects');
  const locale = useLocale();
  const [state, formAction, pending] = useActionState(action, { status: 'idle' });

  function control(name: ProjectField) {
    const invalid = state.fields?.includes(name) ?? false;
    const value = String(state.values?.[name] ?? initial[name] ?? '');
    const notes = [name === 'code' && 'code-help', invalid && `${name}-note`].filter(Boolean).join(' ');
    const shared = {
      id: name,
      name,
      required: required.includes(name),
      'aria-invalid': invalid,
      'aria-describedby': notes || undefined,
      className: box,
      defaultValue: value,
    };
    // A new key makes the list show the value it is given after the form is reset.
    if (name === 'status')
      return (
        <select key={value} {...shared}>
          {projectStatuses.map((status) => (
            <option key={status} value={status}>
              {t(`statuses.${status}`)}
            </option>
          ))}
        </select>
      );
    if (name === 'budget_currency')
      return (
        <select key={value} {...shared}>
          {currencies.map(({ code, name: currency }) => (
            <option key={code} value={code}>
              {currency} ({code})
            </option>
          ))}
        </select>
      );
    if (name === 'description') return <textarea rows={5} dir="auto" {...shared} />;
    if (name === 'start_date' || name === 'end_date') return <input type="date" {...shared} />;
    if (name === 'budget_amount') return <input type="text" inputMode="decimal" dir="ltr" autoComplete="off" {...shared} />;
    return <input type="text" dir="auto" autoComplete="off" {...shared} />;
  }

  return (
    <form action={formAction} noValidate className="mt-8 grid gap-5">
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="slug" value={slug} />
      {project && <input type="hidden" name="project" value={project} />}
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
      {projectFields.map((name) => (
        <div key={name} className="grid gap-2">
          <label htmlFor={name} className="font-semibold">
            {t(`fields.${name}`)}
            {!required.includes(name) && <span className="font-normal text-muted"> ({t('optional')})</span>}
          </label>
          {name === 'code' && (
            <p id="code-help" className="text-muted">
              {t('codeHelp')}
            </p>
          )}
          {control(name)}
          {state.fields?.includes(name) && state.problem !== 'codeTaken' && (
            <p id={`${name}-note`} className="text-alarm">
              {t(`invalid.${name}`)}
            </p>
          )}
        </div>
      ))}
      <button
        disabled={pending}
        className="cursor-pointer rounded-md bg-river px-5 py-3 font-semibold text-ground disabled:cursor-wait disabled:opacity-70"
      >
        {submit}
      </button>
    </form>
  );
}
