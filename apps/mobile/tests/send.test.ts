import type { SupabaseClient } from '@supabase/supabase-js';
import { openStorage, type Finished, type Storage, type Submission } from '../src/storage';
import { batchesOf, savedSent, update } from '../src/sync';
import { phone } from './fakes/phone';

jest.mock('expo-sqlite', () => jest.requireActual('./fakes/phone').sqlite);
jest.mock('expo-secure-store', () => jest.requireActual('./fakes/phone').secureStore);
jest.mock('expo-crypto', () => jest.requireActual('./fakes/phone').crypto);

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const sara = { id: uuid(1), email: 'sara@example.com' };
const client = { auth: { getSession: async () => ({ data: { session: { access_token: 't', user: { id: sara.id } } }, error: null }) } } as unknown as SupabaseClient;

/** The website with its rules for sending, as the database has them. The real one is tested in apps/web/tests/e2e/api.spec.ts. */
type Stored = { answers: string; version: string; site: string | null; revision: number; status: string; note: string | null };
const site = {
  stored: new Map<string, Stored>(),
  created: 0,
  photos: new Map<string, string>(),
  files: new Map<string, string>(),
  results: {} as Record<string, string>,
  /** The connection breaks at this call: before the website hears of it, or before its answer gets back. */
  cut: undefined as { at: number; before: boolean } | undefined,
  calls: 0,
};
type Sending = { id: string; version: string; site: string | null; corrects: number | null; answers: object };
function store({ id, version, site: place, corrects, answers }: Sending) {
  if (site.results[id]) return site.results[id];
  const old = site.stored.get(id);
  const text = JSON.stringify(answers);
  if (!old && corrects) return 'forbidden';
  if (!old) {
    site.stored.set(id, { answers: text, version, site: place, revision: 1, status: 'submitted', note: null });
    site.created++;
    return 'created';
  }
  if (old.answers === text && old.site === place && old.revision === (corrects ?? 0) + 1) return 'duplicate';
  if (!corrects || old.status !== 'returned' || old.revision !== corrects) return 'conflict';
  site.stored.set(id, { ...old, answers: text, site: place, revision: old.revision + 1, status: 'submitted', note: null });
  return 'revised';
}
function photo({ id, submission, question }: { id: string; submission: string; question: string }) {
  const row = site.stored.get(submission);
  const named = row && ((JSON.parse(row.answers)[question] as string[] | undefined) ?? []).includes(id);
  if (site.files.has(id)) {
    site.photos.set(id, submission);
    return { state: 'arrived' };
  }
  if (!named || !['submitted', 'returned'].includes(row.status)) return { state: 'refused' };
  return { state: 'send', url: `https://files.example.org/${id}` };
}
function handle(url: URL, init?: RequestInit): object | null {
  const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
  if (url.host === 'files.example.org') {
    if (!site.files.has(url.pathname.slice(1))) site.files.set(url.pathname.slice(1), new TextDecoder().decode(init!.body as Uint8Array));
    return {};
  }
  switch (url.pathname.replace('/api/v1/', '')) {
    case 'sync/submissions': return { results: body.submissions.map((one: Sending) => ({ id: one.id, result: store(one) })) };
    case 'sync/photos': return photo(body);
    case 'projects': return { organizations: [], projects: [] };
    case 'submissions':
      return {
        submissions: [...site.stored].map(([id, one]) => ({
          id, project_id: uuid(2), form_id: uuid(3), version_id: one.version, name: 'Water', name_ar: null, status: one.status, revision: one.revision,
          note: one.note, collected_at: '2026-12-01T08:00:00Z', site: one.site, answers: one.status === 'returned' ? JSON.parse(one.answers) : null,
        })),
      };
    default: return { id: uuid(4), definition: { next: 2, questions: [] } };
  }
}

beforeEach(() => {
  phone.reset();
  Object.assign(site, { created: 0, results: {}, cut: undefined, calls: 0 });
  for (const map of [site.stored, site.photos, site.files]) map.clear();
  process.env.EXPO_PUBLIC_SITE_URL = 'https://example.org';
  global.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const now = ++site.calls;
    if (site.cut?.at === now && site.cut.before) throw new TypeError('Network request failed');
    const reply = handle(new URL(String(input)), init);
    if (site.cut?.at === now) throw new TypeError('Network request failed');
    return new Response(JSON.stringify(reply), { status: 200 });
  }) as typeof fetch;
});

async function signedIn() {
  const storage = await openStorage();
  await storage.setItem('account', JSON.stringify(sara));
  return storage;
}
const draft = (n: number, answers: object): Submission => ({
  id: uuid(n), project: uuid(2), form: uuid(3), version: uuid(4), title: '{"name":"Water","name_ar":null}', site: null, answers: JSON.stringify(answers), state: 'draft', changed_at: '', corrects: null, reason: null,
});
async function finished(storage: Storage, n: number, text: string, photos: number[] = []) {
  const ids = photos.map((one) => uuid(one));
  const answers = { q1: text, ...(ids.length && { q2: ids }) };
  await storage.saveDraft(sara.id, draft(n, answers));
  for (const id of ids) await storage.addPhoto(uuid(n), { id, question: 'q2', preview: 'p' }, new TextEncoder().encode(`picture ${id}`));
  await storage.finish(uuid(n), JSON.stringify(answers), ids);
}
const sync = (storage: Storage) => update(client, storage, sara, 'ar', () => {});
const states = async (storage: Storage) => (await storage.submissions(sara.id)).map(({ state, reason }) => [state, reason]);
const count = (table: string) => phone.disk.file.prepare(`select count(*) as n from ${table}`).get()!.n;

it('sends answers, then their photos, and keeps nothing that has arrived', async () => {
  const storage = await signedIn();
  await finished(storage, 10, 'نهر', [20, 21]);
  await finished(storage, 11, 'بئر');
  await storage.saveDraft(sara.id, draft(12, { q1: 'لم تكتمل' }));
  expect(await sync(storage)).toBeNull();
  expect([...site.stored.keys()].sort()).toEqual([uuid(10), uuid(11)]);
  expect(site.files.get(uuid(20))).toBe(`picture ${uuid(20)}`);
  expect([...site.photos.keys()].sort()).toEqual([uuid(20), uuid(21)]);
  expect(await states(storage)).toEqual([['draft', null]]); // what is not finished stays and is not sent
  expect(count('photos')).toBe(0);
  expect((await savedSent(storage)).map(({ id }) => id).sort()).toEqual([uuid(10), uuid(11)]);
});

describe('nothing is lost and nothing doubled', () => {
  const whole = (storage: Storage) => Promise.all([finished(storage, 10, 'نهر', [20, 21]), finished(storage, 11, 'بئر', [22])]);
  const complete = async (storage: Storage) => {
    expect(await sync(storage)).toBeNull();
    expect(site.created).toBe(2);
    expect([...site.stored].map(([id, { revision }]) => [id, revision]).sort()).toEqual([[uuid(10), 1], [uuid(11), 1]]);
    expect([...site.photos.keys()].sort()).toEqual([uuid(20), uuid(21), uuid(22)]);
    expect(await storage.submissions(sara.id)).toEqual([]);
    expect(count('photos')).toBe(0);
  };
  /** At every moment, answers and photos are on the phone or on the website. */
  const allThere = () => {
    for (const [table, ids, there] of [['submissions', [10, 11], site.stored], ['photos', [20, 21, 22], site.files]] as const)
      for (const id of ids.map(uuid)) expect(!!phone.disk.file.prepare(`select 1 from ${table} where id = ?`).get(id) || there.has(id)).toBe(true);
  };

  it.each([true, false])('when the connection breaks at any request (before the website hears it: %s)', async (before) => {
    for (let at = 1; ; at++) {
      phone.reset();
      Object.assign(site, { created: 0, calls: 0, cut: { at, before } });
      for (const map of [site.stored, site.photos, site.files]) map.clear();
      const storage = await signedIn();
      await whole(storage);
      const trouble = await sync(storage);
      allThere();
      const reached = site.calls >= at;
      site.cut = undefined;
      await complete(storage);
      if (!reached) break;
      expect(trouble).toBe('offline');
      expect(at).toBeLessThan(40);
    }
  });

  it('when the app is killed before any write', async () => {
    for (let writes = 0; ; writes++) {
      phone.reset();
      Object.assign(site, { created: 0, calls: 0 });
      for (const map of [site.stored, site.photos, site.files]) map.clear();
      await whole(await signedIn());
      phone.writesLeft = writes;
      const trouble = await sync(await openStorage());
      phone.writesLeft = Infinity;
      allThere();
      await complete(await openStorage());
      if (!trouble) break;
      expect(writes).toBeLessThan(60);
    }
  });
});

describe('what the website does not take stays on the phone', () => {
  it.each(['forbidden', 'site', 'invalid'] as const)('%s, and does not hold up the others', async (result) => {
    const storage = await signedIn();
    await finished(storage, 10, 'نهر', [20]);
    await finished(storage, 11, 'بئر');
    site.results[uuid(10)] = result;
    expect(await sync(storage)).toBeNull();
    expect(site.stored.has(uuid(11))).toBe(true);
    expect(await states(storage)).toEqual([['refused', result]]);
    expect(count('photos')).toBe(1);
    // Opened, finished again and now taken.
    site.results = {};
    await storage.reopen(uuid(10));
    await storage.finish(uuid(10), JSON.stringify({ q1: 'نهر', q2: [uuid(20)] }), [uuid(20)]);
    expect(await sync(storage)).toBeNull();
    expect(await storage.submissions(sara.id)).toEqual([]);
  });

  it('answers that were changed after an attempt that had arrived', async () => {
    const storage = await signedIn();
    await finished(storage, 10, 'نهر');
    site.cut = { at: 1, before: false };
    expect(await sync(storage)).toBe('offline');
    site.cut = undefined;
    await storage.reopen(uuid(10));
    await storage.finish(uuid(10), JSON.stringify({ q1: 'بئر' }), []);
    expect(await sync(storage)).toBeNull();
    expect(JSON.parse(site.stored.get(uuid(10))!.answers)).toEqual({ q1: 'نهر' }); // nothing is overwritten
    expect(await storage.submissions(sara.id)).toMatchObject([{ state: 'refused', reason: 'sentBefore', answers: '{"q1":"بئر"}' }]);
  });

  it('photos that come after the decision', async () => {
    const storage = await signedIn();
    await finished(storage, 10, 'نهر', [20, 21]);
    site.cut = { at: 2, before: true }; // the answers arrive, the photos do not
    expect(await sync(storage)).toBe('offline');
    expect(await states(storage)).toEqual([['photos', null]]);
    site.cut = undefined;
    site.stored.get(uuid(10))!.status = 'approved';
    expect(await sync(storage)).toBeNull();
    expect(await states(storage)).toEqual([['refused', 'photos']]);
    expect(count('photos')).toBe(2);
  });

  it('tries again later when the website is in trouble with one of them', async () => {
    const storage = await signedIn();
    await finished(storage, 10, 'نهر');
    site.results[uuid(10)] = 'unavailable';
    expect(await sync(storage)).toBe('unavailable');
    expect(await states(storage)).toEqual([['waiting', null]]);
  });
});

it('a returned answer is corrected, with the photos it had and new ones', async () => {
  const storage = await signedIn();
  await finished(storage, 10, 'نهر', [20]);
  await sync(storage);
  Object.assign(site.stored.get(uuid(10))!, { status: 'returned', note: 'أي نهر؟' });
  await sync(storage);
  const [returned] = await savedSent(storage);
  expect(returned).toMatchObject({ status: 'returned', note: 'أي نهر؟', revision: 1, answers: { q1: 'نهر', q2: [uuid(20)] } });
  expect(await storage.definition(uuid(4))).not.toBeNull(); // its questions came too, although no project lists them

  await storage.correct(sara.id, { ...draft(10, returned!.answers as object), corrects: returned!.revision }, returned!.collected_at);
  await storage.addPhoto(uuid(10), { id: uuid(21), question: 'q2', preview: 'p' }, new TextEncoder().encode('new'));
  const answers = { q1: 'الفرات', q2: [uuid(20), uuid(21)] };
  await storage.finish(uuid(10), JSON.stringify(answers), [uuid(20), uuid(21)]);
  expect(await sync(storage)).toBeNull();
  expect(site.stored.get(uuid(10))).toMatchObject({ revision: 2, status: 'submitted', answers: JSON.stringify(answers) });
  expect([...site.photos.keys()].sort()).toEqual([uuid(20), uuid(21)]);
  expect(site.created).toBe(1);
  expect(await storage.submissions(sara.id)).toEqual([]);
});

it('a correction that comes too late is kept and explained', async () => {
  const storage = await signedIn();
  await finished(storage, 10, 'نهر');
  await sync(storage);
  await storage.correct(sara.id, { ...draft(10, { q1: 'الفرات' }), corrects: 1 }, '2026-12-01T08:00:00Z');
  await storage.finish(uuid(10), '{"q1":"الفرات"}', []);
  expect(await sync(storage)).toBeNull();
  expect(await states(storage)).toEqual([['refused', 'closed']]);
});

it('many answers go in several requests, and a very long one alone', () => {
  const of = (length: number) => ({ answers: 'x'.repeat(length) }) as Finished;
  expect(batchesOf(Array.from({ length: 45 }, () => of(10))).map((one) => one.length)).toEqual([20, 20, 5]);
  expect(batchesOf([of(600_000), of(600_000), of(10)]).map((one) => one.length)).toEqual([1, 2]);
  expect(batchesOf([])).toEqual([]);
});

it('a phone with the earlier version keeps its answers and photos', async () => {
  const storage = await signedIn();
  await finished(storage, 10, 'نهر', [20]);
  // As version 1 of this table left it.
  phone.disk.file.exec(`drop trigger photos_leave; alter table submissions rename to later;
    create table submissions (id text primary key, person text not null, project text not null, form text not null, version text not null, title text not null,
      site text, answers text not null, state text not null default 'draft' check (state in ('draft', 'waiting')), changed_at text not null, collected_at text) strict;
    insert into submissions select id, person, project, form, version, title, site, answers, state, changed_at, collected_at from later; drop table later;
    create trigger photos_leave after delete on submissions begin delete from photos where submission = old.id; end; PRAGMA user_version = 3`);
  expect(await states(await openStorage())).toEqual([['waiting', null]]);
  expect(count('photos')).toBe(1);
  expect(await sync(await openStorage())).toBeNull();
  expect(site.files.size).toBe(1);
});
