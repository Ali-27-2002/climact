import { apiRefusal, type FieldWork, fieldWork, formVersion } from '@climact/core';
import { isAuthRetryableFetchError, type SupabaseClient } from '@supabase/supabase-js';
import type { Account } from './session';
import type { Storage } from './storage';

/** ended: the person must sign in again. Everything else leaves the person working with what is on the phone. */
export type SyncProblem = 'ended' | 'offline' | 'updateApp' | 'unavailable';
class SyncError extends Error {
  constructor(readonly problem: SyncProblem) {
    super(problem);
  }
}
export type SavedWork = { at: string; work: FieldWork };

const patience = 60_000; // milliseconds; signal in the field is slow

export async function savedWork(storage: Storage): Promise<SavedWork | null> {
  const saved = await storage.getItem('work');
  return saved ? JSON.parse(saved) : null;
}

/** The access token, if it still belongs to the person this phone knows. */
async function tokenOf(client: SupabaseClient, account: Account) {
  const { data, error } = await client.auth.getSession(); // renews an expired one
  if (error && isAuthRetryableFetchError(error)) throw new SyncError(error.status ? 'unavailable' : 'offline');
  if (error && (error.status ?? 400) >= 429) throw new SyncError('unavailable');
  if (data.session?.user.id !== account.id) throw new SyncError('ended');
  return data.session.access_token;
}

async function get(path: string, token: string, language: string): Promise<unknown> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), patience);
  try {
    const reply = await fetch(`${process.env.EXPO_PUBLIC_SITE_URL}/api/v1/${path}`, {
      headers: { Authorization: `Bearer ${token}`, 'Accept-Language': language },
      signal: stop.signal,
    }).catch(() => {
      throw new SyncError('offline');
    });
    // A network that asks to sign in on a page of its own also answers, but not with this.
    const body: unknown = await reply.json().catch(() => null);
    if (reply.ok) return body;
    const code = apiRefusal.safeParse(body).data?.code;
    throw new SyncError(code === 'signIn' || code === 'secondStep' ? 'ended' : code === 'updateApp' ? code : 'unavailable');
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Brings what this person may see now, and drops what they may no longer see. The whole list comes each time: a list of
 * changes would miss what becomes visible, or stops being visible, because a role changed and not the thing itself.
 * Questions are large but never change, so each version comes once.
 */
export async function update(client: SupabaseClient, storage: Storage, account: Account, language: string, onList: () => void): Promise<SyncProblem | null> {
  try {
    const token = await tokenOf(client, account);
    const work = fieldWork.parse(await get('projects', token, language));
    const versions = work.projects.flatMap(({ forms }) => forms.map(({ version_id }) => version_id));
    await storage.saveWork(account.id, JSON.stringify({ at: new Date().toISOString(), work } satisfies SavedWork), versions);
    onList();
    for (const id of versions) {
      if (await storage.definition(id)) continue;
      const { definition } = formVersion.parse(await get(`form-versions/${id}`, token, language));
      await storage.saveDefinition(account.id, id, JSON.stringify(definition));
    }
    return null;
  } catch (error) {
    return error instanceof SyncError ? error.problem : 'unavailable';
  }
}
