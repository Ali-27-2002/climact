import {
  apiRefusal, type FieldWork, fieldWork, formVersion, mostSubmissions, photoReply, sendReply, type SendResult, type Sent, sentWork,
} from '@climact/core';
import { isAuthRetryableFetchError, type SupabaseClient } from '@supabase/supabase-js';
import type { Account } from './session';
import type { Finished, Refused, Storage } from './storage';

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

/** What this person sent, as the website last told it. */
export async function savedSent(storage: Storage): Promise<Sent[]> {
  const saved = await storage.getItem('sent');
  return saved ? JSON.parse(saved) : [];
}

/** The access token, if it still belongs to the person this phone knows. */
async function tokenOf(client: SupabaseClient, account: Account) {
  const { data, error } = await client.auth.getSession(); // renews an expired one
  if (error && isAuthRetryableFetchError(error)) throw new SyncError(error.status ? 'unavailable' : 'offline');
  if (error && (error.status ?? 400) >= 429) throw new SyncError('unavailable');
  if (data.session?.user.id !== account.id) throw new SyncError('ended');
  return data.session.access_token;
}

type Ask = (path: string, body?: object) => Promise<unknown>;
async function ask(token: string, language: string, path: string, body?: object): Promise<unknown> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), patience);
  try {
    const reply = await fetch(`${process.env.EXPO_PUBLIC_SITE_URL}/api/v1/${path}`, {
      headers: { Authorization: `Bearer ${token}`, 'Accept-Language': language, ...(body && { 'Content-Type': 'application/json' }) },
      ...(body && { method: 'POST', body: JSON.stringify(body) }),
      signal: stop.signal,
    }).catch(() => {
      throw new SyncError('offline');
    });
    // A network that asks to sign in on a page of its own also answers, but not with this.
    const answer: unknown = await reply.json().catch(() => null);
    if (reply.ok) return answer;
    const code = apiRefusal.safeParse(answer).data?.code;
    throw new SyncError(code === 'signIn' || code === 'secondStep' ? 'ended' : code === 'updateApp' || code === 'badRequest' ? 'updateApp' : 'unavailable');
  } finally {
    clearTimeout(timer);
  }
}

const mostText = 1_000_000; // characters in one request
/** As many as fit into one request, and at least one. */
export function batchesOf(waiting: Finished[]) {
  const batches: Finished[][] = [];
  let size = 0;
  for (const one of waiting) {
    const last = batches.at(-1);
    size += one.answers.length;
    if (last && last.length < mostSubmissions && size <= mostText) last.push(one);
    else {
      batches.push([one]);
      size = one.answers.length;
    }
  }
  return batches;
}
const reasonOf = (result: SendResult, { corrects }: Finished): Refused | undefined => {
  if (result === 'conflict') return corrects ? 'closed' : 'sentBefore';
  return result === 'forbidden' || result === 'site' || result === 'invalid' ? result : undefined;
};

/**
 * Sends finished answers, then their photos. Each step leaves the phone in a state from which the next start goes on: what the
 * website has confirmed is marked at once, and sending something twice stores it once. Returns whether anything has to wait.
 */
async function send(ask: Ask, storage: Storage, person: string) {
  let later = false;
  await storage.sweep(person);
  for (const batch of batchesOf(await storage.waiting(person))) {
    const { results } = sendReply.parse(
      await ask('sync/submissions', {
        submissions: batch.map(({ id, version, site, answers, corrects, collected_at }) => ({ id, version, site, collected_at, corrects, answers: JSON.parse(answers) })),
      }),
    );
    for (const one of batch) {
      const result = results.find(({ id }) => id === one.id)?.result ?? 'unavailable';
      const reason = reasonOf(result, one);
      if (reason) await storage.refused(one.id, one.changed_at, reason);
      else if (result === 'unavailable') later = true;
      else await storage.arrived(one.id, one.changed_at);
    }
  }
  const given = new Set<string>();
  for (const { id, submission, question, changed_at } of await storage.photosToSend(person)) {
    if (given.has(submission)) continue;
    const name = { id, submission, question };
    let reply = photoReply.parse(await ask('sync/photos', name));
    if (reply.state === 'send') {
      const content = await storage.photoContent(id);
      if (!content) continue; // removed meanwhile
      await put(reply.url, content);
      reply = photoReply.parse(await ask('sync/photos', name));
    }
    if (reply.state === 'arrived') await storage.photoArrived(id, submission);
    else if (reply.state === 'refused') {
      await storage.refused(submission, changed_at, 'photos');
      given.add(submission);
    } else later = true;
  }
  return later;
}

/** Straight to the file storage, which takes larger things than the website. Whether it arrived is asked afterwards. */
async function put(url: string, content: Uint8Array) {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 5 * patience);
  try {
    await fetch(url, { method: 'PUT', headers: { 'Content-Type': 'image/jpeg' }, body: content as Uint8Array<ArrayBuffer>, signal: stop.signal });
  } catch {
    throw new SyncError('offline');
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Sends what is finished, then brings what this person may see now, and drops what they may no longer see. The whole list
 * comes each time: a list of changes would miss what becomes visible, or stops being visible, because a role changed and not
 * the thing itself.
 * Questions are large but never change, so each version comes once.
 */
export async function update(client: SupabaseClient, storage: Storage, account: Account, language: string, onList: () => void): Promise<SyncProblem | null> {
  try {
    const token = await tokenOf(client, account);
    const request: Ask = (path, body) => ask(token, language, path, body);
    const later = await send(request, storage, account.id);
    const { submissions } = sentWork.parse(await request('submissions'));
    await storage.saveSent(account.id, JSON.stringify(submissions));
    const work = fieldWork.parse(await request('projects'));
    // Returned answers are corrected with the questions they were given to, which may not be the newest.
    const returned = submissions.filter(({ status }) => status === 'returned').map(({ version_id }) => version_id);
    const versions = [...new Set([...work.projects.flatMap(({ forms }) => forms.map(({ version_id }) => version_id)), ...returned])];
    await storage.saveWork(account.id, JSON.stringify({ at: new Date().toISOString(), work } satisfies SavedWork), versions);
    onList();
    for (const id of versions) {
      if (await storage.definition(id)) continue;
      const { definition } = formVersion.parse(await request(`form-versions/${id}`));
      await storage.saveDefinition(account.id, id, JSON.stringify(definition));
    }
    return later ? 'unavailable' : null;
  } catch (error) {
    return error instanceof SyncError ? error.problem : 'unavailable';
  }
}
