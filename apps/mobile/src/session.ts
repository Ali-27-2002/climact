import { problemOf, type Problem, readCode, signInForm } from '@climact/core';
import { createClient, isAuthRetryableFetchError, processLock, type SupabaseClient } from '@supabase/supabase-js';
import type { Storage } from './storage';

export type Account = { id: string; email: string };
export type SignInProblem = Problem | 'offline' | 'email' | 'password' | 'otherPerson';
export type SignInResult = { account: Account } | { factorId: string } | { problem: SignInProblem };

export function connect(storage: Storage) {
  // Expo puts these two into the app when it is built, and only if they are written out in full like this.
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key?.startsWith('sb_publishable_')) throw new Error('settings missing'); // also refuses the secret key
  if (!process.env.EXPO_PUBLIC_SITE_URL) throw new Error('settings missing');
  return createClient(url, key, {
    auth: { storage, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, lock: processLock },
  });
}

const failure = (error: { code?: string; status?: number }): { problem: SignInProblem } => ({
  problem: isAuthRetryableFetchError(error) && !error.status ? 'offline' : problemOf(error),
});

// Written only after every step of signing in, and read without the network: an expired session must not lock anyone out.
const ACCOUNT = 'account';
export async function savedAccount(storage: Storage): Promise<Account | null> {
  const saved = await storage.getItem(ACCOUNT);
  return saved ? JSON.parse(saved) : null;
}
async function remember(client: SupabaseClient, storage: Storage, user: { id: string; email?: string }): Promise<SignInResult> {
  if (await storage.holdsOthersAnswers(user.id)) {
    await client.auth.signOut({ scope: 'local' }).catch(() => {});
    return { problem: 'otherPerson' };
  }
  const account = { id: user.id, email: user.email ?? '' };
  // Signing in again keeps what was downloaded; another person must not find it.
  if ((await savedAccount(storage))?.id !== account.id) await storage.forgetWork();
  await storage.setItem(ACCOUNT, JSON.stringify(account));
  return { account };
}

export async function signIn(client: SupabaseClient, storage: Storage, typed: { email: string; password: string }): Promise<SignInResult> {
  const form = signInForm.safeParse(typed);
  if (!form.success) return { problem: form.error.issues[0]?.path[0] === 'email' ? 'email' : 'password' };
  const { data, error } = await client.auth.signInWithPassword(form.data);
  if (error) return failure(error);
  const factor = data.user.factors?.find(({ status }) => status === 'verified');
  return factor ? { factorId: factor.id } : remember(client, storage, data.user);
}

export async function passTwoStep(client: SupabaseClient, storage: Storage, factorId: string, typed: string): Promise<SignInResult> {
  const code = readCode(typed);
  if (!code) return { problem: 'code' };
  const { data, error } = await client.auth.mfa.challengeAndVerify({ factorId, code });
  return error ? failure(error) : remember(client, storage, data.user);
}

/** Answers that were not sent stay, encrypted, until the same person signs in again. */
export async function signOut(client: SupabaseClient, storage: Storage) {
  await client.auth.signOut({ scope: 'local' }).catch(() => {}); // whatever the server says, this phone forgets the person
  await storage.clear();
}
