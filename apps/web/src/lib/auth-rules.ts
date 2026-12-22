import { z } from 'zod';

export type Field = 'fullName' | 'email' | 'password';
export type Problem = 'credentials' | 'unconfirmed' | 'tooMany' | 'unavailable' | 'weakPassword' | 'samePassword' | 'linkExpired' | 'code';
export type FormState = {
  status: 'idle' | 'sent' | 'error';
  problem?: Problem;
  fields?: Field[];
  values?: { email?: string; fullName?: string };
};

export type TwoStepState = { problem?: Problem; enrolment?: { factorId: string; qr: string; secret: string } };

const email = z.string().trim().toLowerCase().max(254).pipe(z.email());
// The upper limit is in bytes: the password hash ignores anything beyond 72.
const newPassword = z.string().min(10).refine((p) => new TextEncoder().encode(p).length <= 72);

export const forms = {
  signIn: z.object({ email, password: z.string().min(1) }),
  signUp: z.object({ fullName: z.string().trim().min(2).max(120), email, password: newPassword }),
  forgot: z.object({ email }),
  reset: z.object({ password: newPassword }),
};

type AuthError = { code?: string; status?: number };

/** What to tell the person. Never says whether an address is registered. */
export function problemOf({ code, status }: AuthError): Problem {
  if (code === 'invalid_credentials') return 'credentials';
  if (code === 'email_not_confirmed') return 'unconfirmed'; // only returned after a correct password
  if (code === 'weak_password') return 'weakPassword';
  if (code === 'same_password') return 'samePassword';
  if (code === 'session_not_found' || code === 'session_expired') return 'linkExpired';
  if (code?.startsWith('mfa_verification_') || code === 'mfa_challenge_expired') return 'code';
  if (status === 429) return 'tooMany';
  return 'unavailable';
}

/** Answers that differ between known and unknown addresses; the form shows "message sent" for all of them. */
export const revealsAccount = ({ code }: AuthError) =>
  ['user_already_exists', 'email_exists', 'user_not_found', 'over_email_send_rate_limit'].includes(code ?? '');

/** Where to go after signing in or following an email link. Only these pages of this site. */
export const safeNext = (next: unknown, fallback = '/ar/account') =>
  typeof next === 'string' && /^\/(ar|en)\/(account|reset-password|invite\/[\w-]{43})$/.test(next) ? next : fallback;

/** Six digits, also as typed on an Arabic or Persian keyboard, or null. */
export function readCode(typed: unknown) {
  const code = String(typed ?? '')
    .replace(/[\u0660-\u0669\u06f0-\u06f9]/g, (digit) => String(digit.charCodeAt(0) & 15))
    .replace(/\s/g, '');
  return /^\d{6}$/.test(code) ? code : null;
}
