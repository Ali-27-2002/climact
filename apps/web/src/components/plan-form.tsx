'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useActionState } from 'react';
import { saveActivity, saveTask, setTaskStatus } from '@/lib/plan-actions';
import { nextStatuses, type PlanField, planFields, type PlanKind, type TaskStatus } from '@/lib/plan-rules';

const box = 'w-full min-w-0 rounded-md border border-muted bg-surface px-3 py-3 text-start aria-[invalid=true]:border-alarm';
const required: PlanField[] = ['name', 'title', 'status', 'completion', 'priority'];

type Props = {
  kind: PlanKind;
  submit: string;
  slug: string;
  project: string;
  id?: string;
  initial: Partial<Record<PlanField, string | number | null>>;
  /** Fields that are chosen from a list. */
  options: Partial<Record<PlanField, { value: string; label: string }[]>>;
};

export function PlanForm({ kind, submit, slug, project, id, initial, options }: Props) {
  const t = useTranslations('plan');
  const locale = useLocale();
  const [state, formAction, pending] = useActionState(kind === 'tasks' ? saveTask : saveActivity, {});

  function control(name: PlanField) {
    const invalid = state.fields?.includes(name) ?? false;
    const value = String(state.values?.[name] ?? initial[name] ?? '');
    const notes = [name === 'completion' && 'completion-help', invalid && `${name}-note`].filter(Boolean).join(' ');
    const shared = {
      id: name,
      name,
      required: required.includes(name),
      'aria-invalid': invalid,
      'aria-describedby': notes || undefined,
      className: box,
      defaultValue: value,
    };
    const list = options[name];
    // A new key makes the list show the value it is given after the form is reset.
    if (list)
      return (
        <select key={value} {...shared}>
          {!required.includes(name) && <option value="">{t('notSet')}</option>}
          {list.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      );
    if (name === 'description') return <textarea rows={5} dir="auto" {...shared} />;
    if (name.endsWith('_date')) return <input type="date" {...shared} />;
    if (name === 'completion') return <input type="text" inputMode="numeric" dir="ltr" autoComplete="off" {...shared} />;
    return <input type="text" dir="auto" autoComplete="off" {...shared} />;
  }

  return (
    <form action={formAction} noValidate className="mt-8 grid gap-5">
      {Object.entries({ locale, slug, project, id: id ?? '' }).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      {state.problem && (
        <p role="alert" className="border-s-4 border-alarm ps-4 leading-relaxed">
          {t(`problems.${state.problem}`)}
        </p>
      )}
      {planFields[kind].map((name) => (
        <div key={name} className="grid gap-2">
          <label htmlFor={name} className="font-semibold">
            {t(`fields.${name}`)}
            {!required.includes(name) && <span className="font-normal text-muted"> ({t('optional')})</span>}
          </label>
          {name === 'completion' && (
            <p id="completion-help" className="text-muted">
              {t('completionHelp')}
            </p>
          )}
          {control(name)}
          {state.fields?.includes(name) && (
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

/** Buttons with which people report on their own task. */
export function OwnTaskControls({ task, title, status }: { task: string; title: string; status: TaskStatus }) {
  const t = useTranslations('plan');
  const [state, action, pending] = useActionState(setTaskStatus, {});
  return (
    <form action={action} className="mt-3 grid gap-3">
      <input type="hidden" name="locale" value={useLocale()} />
      <input type="hidden" name="task" value={task} />
      {state.problem && (
        <p role="alert" className="border-s-4 border-alarm ps-4 leading-relaxed">
          {t(state.problem === 'denied' ? 'problems.notYours' : 'problems.unavailable')}
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        {nextStatuses[status].map((next) => (
          <button
            key={next}
            name="status"
            value={next}
            disabled={pending}
            className="cursor-pointer rounded-md border border-river px-4 py-2 font-semibold text-river disabled:cursor-wait disabled:opacity-70"
          >
            {t(`own.${next}`)}
            <span className="sr-only"> {title}</span>
          </button>
        ))}
      </div>
    </form>
  );
}
