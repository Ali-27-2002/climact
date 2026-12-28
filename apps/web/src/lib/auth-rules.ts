import { email, type Problem, signInForm } from '@climact/core';
import { z } from 'zod';

export { type Problem, problemOf, readCode } from '@climact/core';

export type Field = 'fullName' | 'email' | 'password';
export type FormState = {
  status: 'idle' | 'sent' | 'error';
  problem?: Problem;
  fields?: Field[];
  values?: { email?: string; fullName?: string };
};

export type TwoStepState = { problem?: Problem; enrolment?: { factorId: string; qr: string; secret: string } };

// The upper limit is in bytes: the password hash ignores anything beyond 72.
const newPassword = z.string().min(10).refine((p) => new TextEncoder().encode(p).length <= 72);

export const forms = {
  signIn: signInForm,
  signUp: z.object({ fullName: z.string().trim().min(2).max(120), email, password: newPassword }),
  forgot: z.object({ email }),
  reset: z.object({ password: newPassword }),
};

type AuthError = { code?: string; status?: number };

/** Answers that differ between known and unknown addresses; the form shows "message sent" for all of them. */
export const revealsAccount = ({ code }: AuthError) =>
  ['user_already_exists', 'email_exists', 'user_not_found', 'over_email_send_rate_limit'].includes(code ?? '');

/** Where to go after signing in or following an email link. Only these pages of this site. */
export const safeNext = (next: unknown, fallback = '/ar/account') =>
  typeof next === 'string' && /^\/(ar|en)\/(account|reset-password|invite\/[\w-]{43})$/.test(next) ? next : fallback;
