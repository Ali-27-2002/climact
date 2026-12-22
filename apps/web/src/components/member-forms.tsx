'use client';

import { useLocale, useTranslations } from 'next-intl';
import { type ReactNode, useActionState, useState } from 'react';
import { acceptInvitation, changeMember, invite, leaveOrganization, revokeInvitation } from '@/lib/member-actions';
import { invitedRoles, type MemberProblem, type Role, roles } from '@/lib/member-rules';

const primary =
  'cursor-pointer rounded-md bg-river px-5 py-3 font-semibold text-ground disabled:cursor-wait disabled:opacity-70';
const quiet = 'cursor-pointer py-2 text-river underline underline-offset-4 disabled:cursor-wait disabled:opacity-70';
const danger = 'cursor-pointer py-2 text-alarm underline underline-offset-4 disabled:cursor-wait disabled:opacity-70';
const box = 'rounded-md border border-muted bg-surface px-3 py-3 text-start aria-[invalid=true]:border-alarm';

function Problem({ problem }: { problem?: MemberProblem }) {
  const t = useTranslations('members.problems');
  return problem ? (
    <p role="alert" className="border-s-4 border-alarm ps-4 leading-relaxed">
      {t(problem)}
    </p>
  ) : null;
}

function Hidden({ slug }: { slug?: string }) {
  return (
    <>
      <input type="hidden" name="locale" value={useLocale()} />
      {slug && <input type="hidden" name="slug" value={slug} />}
    </>
  );
}

/** Opens first, acts second, so that one stray tap removes nobody. */
function Confirm({ label, children }: { label: string; children: ReactNode }) {
  return (
    <details>
      <summary className={danger}>{label}</summary>
      <div className="mt-2 grid justify-items-start gap-2 border-s-4 border-alarm ps-4">{children}</div>
    </details>
  );
}

export function InviteForm({ slug }: { slug: string }) {
  const t = useTranslations('members');
  const [state, action, pending] = useActionState(invite, {});
  const [copied, setCopied] = useState('');
  const { link } = state;

  return (
    <form action={action} noValidate className="mt-5 grid max-w-md gap-5">
      <Hidden slug={slug} />
      <Problem problem={state.problem} />
      <div className="grid gap-2">
        <label htmlFor="email" className="font-semibold">
          {t('email')}
        </label>
        <input
          id="email"
          name="email"
          type="email"
          dir="ltr"
          autoComplete="off"
          required
          aria-invalid={state.problem === 'email'}
          defaultValue={link ? '' : state.email}
          className={box}
        />
      </div>
      <div className="grid gap-2">
        <label htmlFor="invite-role" className="font-semibold">
          {t('role')}
        </label>
        <select key={state.role} id="invite-role" name="role" defaultValue={state.role} className={box}>
          {invitedRoles.map((role) => (
            <option key={role} value={role}>
              {t(`roles.${role}`)}
            </option>
          ))}
        </select>
      </div>
      <button disabled={pending} className={primary}>
        {t('createLink')}
      </button>
      {link && (
        <div role="status" className="border-s-4 border-reed ps-4 leading-relaxed">
          <p>{t.rich('linkReady', { email: () => <bdi className="font-semibold break-all">{state.email}</bdi> })}</p>
          <code dir="ltr" className="mt-3 block rounded-md border border-line bg-surface p-3 text-sm break-all select-all">
            {link}
          </code>
          <button type="button" className={quiet} onClick={() => navigator.clipboard.writeText(link).then(() => setCopied(link))}>
            {t(copied === link ? 'copied' : 'copy')}
          </button>
        </div>
      )}
    </form>
  );
}

type Member = { id: string; role: Role; suspended: boolean };

export function MemberControls({ slug, member, name, canOwn }: { slug: string; member: Member; name: string; canOwn: boolean }) {
  const t = useTranslations('members');
  const [state, action, pending] = useActionState(changeMember, {});
  return (
    <form action={action} className="mt-3 grid gap-3">
      <Hidden slug={slug} />
      <input type="hidden" name="user" value={member.id} />
      <Problem problem={state.problem} />
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <select key={member.role} name="role" defaultValue={member.role} aria-label={t('roleOf', { name })} className={box}>
          {roles
            .filter((role) => canOwn || role !== 'owner')
            .map((role) => (
              <option key={role} value={role}>
                {t(`roles.${role}`)}
              </option>
            ))}
        </select>
        <button name="do" value="role" disabled={pending} className={quiet}>
          {t('saveRole')}
        </button>
        <button name="do" value={member.suspended ? 'activate' : 'suspend'} disabled={pending} className={quiet}>
          {t(member.suspended ? 'activate' : 'suspend')}
        </button>
        <Confirm label={t('remove')}>
          <p>{t('removeText')}</p>
          <button name="do" value="remove" disabled={pending} className={danger}>
            {t('removeConfirm')}
          </button>
        </Confirm>
      </div>
    </form>
  );
}

export function LeaveForm({ slug }: { slug: string }) {
  const t = useTranslations('members');
  const [state, action, pending] = useActionState(leaveOrganization, {});
  return (
    <form action={action} className="mt-3 grid gap-3">
      <Hidden slug={slug} />
      <Problem problem={state.problem} />
      <Confirm label={t('leave')}>
        <p>{t('leaveText')}</p>
        <button disabled={pending} className={danger}>
          {t('leaveConfirm')}
        </button>
      </Confirm>
    </form>
  );
}

export function RevokeForm({ id, email }: { id: string; email: string }) {
  const t = useTranslations('members');
  const [state, action, pending] = useActionState(revokeInvitation, {});
  return (
    <form action={action}>
      <Hidden />
      <input type="hidden" name="id" value={id} />
      <Problem problem={state.problem} />
      <button disabled={pending} aria-label={t('revokeOf', { email })} className={danger}>
        {t('revoke')}
      </button>
    </form>
  );
}

export function AcceptForm({ token, slug }: { token: string; slug: string }) {
  const t = useTranslations('members');
  const [state, action, pending] = useActionState(acceptInvitation, {});
  return (
    <form action={action} className="mt-8 grid gap-5">
      <Hidden slug={slug} />
      <input type="hidden" name="token" value={token} />
      <Problem problem={state.problem} />
      <button disabled={pending} className={primary}>
        {t('join')}
      </button>
    </form>
  );
}
