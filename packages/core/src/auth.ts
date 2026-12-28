import { z } from 'zod';

// Sign-in rules shared by the website and the phone app.
export type Problem = 'credentials' | 'unconfirmed' | 'tooMany' | 'unavailable' | 'weakPassword' | 'samePassword' | 'linkExpired' | 'code';

export const email = z.string().trim().toLowerCase().max(254).pipe(z.email());
export const signInForm = z.object({ email, password: z.string().min(1) });

/** What to tell the person. Never says whether an address is registered. */
export function problemOf({ code, status }: { code?: string; status?: number }): Problem {
  if (code === 'invalid_credentials') return 'credentials';
  if (code === 'email_not_confirmed') return 'unconfirmed'; // only returned after a correct password
  if (code === 'weak_password') return 'weakPassword';
  if (code === 'same_password') return 'samePassword';
  if (code === 'session_not_found' || code === 'session_expired') return 'linkExpired';
  if (code?.startsWith('mfa_verification_') || code === 'mfa_challenge_expired') return 'code';
  if (status === 429) return 'tooMany';
  return 'unavailable';
}

/** Six digits, also as typed on an Arabic or Persian keyboard, or null. */
export function readCode(typed: unknown) {
  const code = String(typed ?? '')
    .replace(/[\u0660-\u0669\u06f0-\u06f9]/g, (digit) => String(digit.charCodeAt(0) & 15))
    .replace(/\s/g, '');
  return /^\d{6}$/.test(code) ? code : null;
}
