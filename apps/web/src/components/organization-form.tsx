'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useActionState } from 'react';
import { kinds, type OrganizationField, type OrganizationFormState } from '@/lib/organization-rules';

type Props = {
  action: (state: OrganizationFormState, form: FormData) => Promise<OrganizationFormState>;
  fields: OrganizationField[];
  submit: string;
  countries: { code: string; name: string }[];
  zones?: { code: string; name: string }[];
  slug?: string;
  initial?: Partial<Record<OrganizationField, string | null>>;
};

const optional: OrganizationField[] = ['name_ar', 'website', 'description'];
const box = 'w-full rounded-md border border-muted bg-surface px-3 py-3 text-start aria-[invalid=true]:border-alarm';

export function OrganizationForm({ action, fields, submit, countries, zones = [], slug, initial = {} }: Props) {
  const t = useTranslations('organizations');
  const locale = useLocale();
  const [state, formAction, pending] = useActionState(action, { status: 'idle' });

  function control(name: OrganizationField) {
    const invalid = state.fields?.includes(name) ?? false;
    const value = state.values?.[name] ?? initial[name] ?? '';
    const shared = {
      id: name,
      name,
      required: !optional.includes(name),
      'aria-invalid': invalid,
      'aria-describedby': invalid ? `${name}-note` : undefined,
      className: box,
      defaultValue: value,
    };
    // A new key makes the list show the value it is given after the form is reset.
    if (name === 'kind')
      return (
        <select key={value} {...shared}>
          {kinds.map((kind) => (
            <option key={kind} value={kind}>
              {t(`kinds.${kind}`)}
            </option>
          ))}
        </select>
      );
    if (name === 'country_code' || name === 'timezone')
      return (
        <select key={value} {...shared}>
          {(name === 'timezone' ? zones : countries).map(({ code, name: label }) => (
            <option key={code} value={code}>
              {label}
            </option>
          ))}
        </select>
      );
    if (name === 'description') return <textarea rows={4} {...shared} />;
    if (name === 'website') return <input type="url" dir="ltr" placeholder="https://" {...shared} />;
    return <input type="text" dir="auto" {...shared} />;
  }

  return (
    <form action={formAction} noValidate className="mt-8 grid gap-5">
      <input type="hidden" name="locale" value={locale} />
      {slug && <input type="hidden" name="slug" value={slug} />}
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
      {fields.map((name) => (
        <div key={name} className="grid gap-2">
          <label htmlFor={name} className="font-semibold">
            {t(`fields.${name}`)}
          </label>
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
