'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useActionState } from 'react';
import type { Field, FormState } from '@/lib/auth-rules';

const inputs = {
  fullName: { type: 'text', autoComplete: 'name', dir: undefined },
  email: { type: 'email', autoComplete: 'email', dir: 'ltr' },
  password: { type: 'password', autoComplete: undefined, dir: 'ltr' },
} as const;

type Props = {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  fields: Field[];
  submit: string;
  /** Choosing a password (shows the rule) or typing an existing one. */
  newPassword?: boolean;
  sent?: string;
  /** Page to open afterwards. */
  next?: string;
};

export function AuthForm({ action, fields, submit, newPassword = false, sent, next }: Props) {
  const t = useTranslations('auth');
  const locale = useLocale();
  const [state, formAction, pending] = useActionState(action, { status: 'idle' });

  if (state.status === 'sent') {
    return (
      <p role="status" className="mt-8 border-s-4 border-reed ps-4 leading-relaxed">
        {sent}
      </p>
    );
  }

  return (
    <form action={formAction} noValidate className="mt-8 grid gap-5">
      <input type="hidden" name="locale" value={locale} />
      {next && <input type="hidden" name="next" value={next} />}
      {state.problem && (
        <p role="alert" className="border-s-4 border-alarm ps-4 leading-relaxed">
          {t(`problems.${state.problem}`)}
        </p>
      )}
      {fields.map((name) => {
        const invalid = state.fields?.includes(name) ?? false;
        const rule = name === 'password' && newPassword;
        const note = invalid ? t(name === 'password' && !newPassword ? 'invalid.required' : `invalid.${name}`) : rule ? t('passwordRule') : null;
        return (
          <div key={name} className="grid gap-2">
            <label htmlFor={name} className="font-semibold">
              {t(`fields.${rule ? 'newPassword' : name}`)}
            </label>
            <input
              id={name}
              name={name}
              {...inputs[name]}
              autoComplete={name === 'password' ? (newPassword ? 'new-password' : 'current-password') : inputs[name].autoComplete}
              defaultValue={name === 'password' ? undefined : state.values?.[name]}
              required
              aria-invalid={invalid}
              aria-describedby={note ? `${name}-note` : undefined}
              className="rounded-md border border-muted bg-surface px-3 py-3 text-start aria-[invalid=true]:border-alarm"
            />
            {note && (
              <p id={`${name}-note`} className={invalid ? 'text-alarm' : 'text-muted'}>
                {note}
              </p>
            )}
          </div>
        );
      })}
      <button
        disabled={pending}
        className="cursor-pointer rounded-md bg-river px-5 py-3 font-semibold text-ground disabled:cursor-wait disabled:opacity-70"
      >
        {submit}
      </button>
    </form>
  );
}
