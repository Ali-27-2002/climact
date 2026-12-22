'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useActionState } from 'react';
import { addToTeam, changeTeam } from '@/lib/project-actions';
import { type ProjectRole, projectRoles, type TeamState } from '@/lib/project-rules';

const quiet = 'cursor-pointer py-2 text-river underline underline-offset-4 disabled:cursor-wait disabled:opacity-70';
const danger = 'cursor-pointer py-2 text-alarm underline underline-offset-4 disabled:cursor-wait disabled:opacity-70';
const box = 'min-w-0 rounded-md border border-muted bg-surface px-3 py-3 text-start';

type Where = { slug: string; project: string };

function Hidden({ slug, project }: Where) {
  return (
    <>
      <input type="hidden" name="locale" value={useLocale()} />
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="project" value={project} />
    </>
  );
}

function Problem({ problem }: TeamState) {
  const t = useTranslations('projects.problems');
  return problem ? (
    <p role="alert" className="border-s-4 border-alarm ps-4 leading-relaxed">
      {t(problem)}
    </p>
  ) : null;
}

function RoleOptions() {
  const t = useTranslations('projects.roles');
  return projectRoles.map((role) => (
    <option key={role} value={role}>
      {t(role)}
    </option>
  ));
}

export function AddToTeamForm({ people, ...where }: Where & { people: { id: string; name: string }[] }) {
  const t = useTranslations('projects.team');
  const [state, action, pending] = useActionState(addToTeam, {});
  return (
    <form action={action} className="mt-5 grid max-w-md gap-5">
      <Hidden {...where} />
      <Problem problem={state.problem} />
      <div className="grid gap-2">
        <label htmlFor="team-person" className="font-semibold">
          {t('person')}
        </label>
        <select id="team-person" name="user" required className={box}>
          {people.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </div>
      <div className="grid gap-2">
        <label htmlFor="team-role" className="font-semibold">
          {t('role')}
        </label>
        <select id="team-role" name="role" defaultValue="collector" className={box}>
          <RoleOptions />
        </select>
      </div>
      <button
        disabled={pending}
        className="cursor-pointer rounded-md bg-river px-5 py-3 font-semibold text-ground disabled:cursor-wait disabled:opacity-70"
      >
        {t('add')}
      </button>
    </form>
  );
}

export function TeamControls({ person, name, role, ...where }: Where & { person: string; name: string; role: ProjectRole }) {
  const t = useTranslations('projects.team');
  const [state, action, pending] = useActionState(changeTeam, {});
  return (
    <form action={action} className="mt-3 grid gap-3">
      <Hidden {...where} />
      <input type="hidden" name="user" value={person} />
      <Problem problem={state.problem} />
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <select key={role} name="role" defaultValue={role} aria-label={t('roleOf', { name })} className={box}>
          <RoleOptions />
        </select>
        <button name="do" value="role" disabled={pending} className={quiet}>
          {t('saveRole')}
        </button>
        {/* Opens first, acts second, so that one stray tap removes nobody. */}
        <details>
          <summary className={danger}>{t('remove')}</summary>
          <div className="mt-2 grid justify-items-start gap-2 border-s-4 border-alarm ps-4">
            <p>{t('removeText')}</p>
            <button name="do" value="remove" disabled={pending} className={danger}>
              {t('removeConfirm')}
            </button>
          </div>
        </details>
      </div>
    </form>
  );
}
