import { mostPhotos } from '@climact/forms';
import { getRandomBytesAsync } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';

/**
 * notEncrypted: this build would write data in the clear, so nothing is stored.
 * locked: there is data, but the key does not open it.
 */
export type StorageProblem = 'notEncrypted' | 'locked' | 'failed';
export class StorageError extends Error {
  constructor(readonly problem: StorageProblem, options?: ErrorOptions) {
    super(problem, options);
  }
}

const KEY = 'climact.database-key';

// Each entry runs once, in order. Never change one that has reached a phone; add another.
const steps = [
  'create table kept (name text primary key, value text not null) strict',
  'create table form_versions (id text primary key, definition text not null) strict',
  // Answers that have not been sent. "waiting" is finished: the row itself is the entry in the outbox.
  // "title" is a copy, for when the form is no longer listed. Photos are here and not in files, because files are not encrypted.
  `create table submissions (
     id text primary key, person text not null, project text not null, form text not null, version text not null, title text not null,
     site text, answers text not null, state text not null default 'draft' check (state in ('draft', 'waiting')),
     changed_at text not null, collected_at text) strict;
   create table photos (
     id text primary key, submission text not null, question text not null, content blob not null, preview text not null) strict;
   create index photos_submission on photos (submission);
   create trigger photos_leave after delete on submissions begin delete from photos where submission = old.id; end`,
  // "photos": the answers have arrived and the photos have not. "refused": the website did not take them, and "reason" says why.
  // "corrects" is the returned revision that these answers replace. SQLite cannot change a check, so the table is made anew.
  `drop trigger photos_leave;
   alter table submissions rename to earlier;
   create table submissions (
     id text primary key, person text not null, project text not null, form text not null, version text not null, title text not null,
     site text, answers text not null, state text not null default 'draft' check (state in ('draft', 'waiting', 'photos', 'refused')),
     changed_at text not null, collected_at text, corrects integer, reason text) strict;
   insert into submissions select *, null, null from earlier;
   drop table earlier;
   create trigger photos_leave after delete on submissions begin delete from photos where submission = old.id; end`,
];

async function newKey() {
  const bytes = await getRandomBytesAsync(32);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function unlock(db: SQLiteDatabase) {
  // Without SQLCipher, setting a key is ignored without an error. Asking for its version is the only way to know.
  const cipher = await db.getFirstAsync<{ cipher_version?: string }>('PRAGMA cipher_version');
  if (!cipher?.cipher_version) throw new StorageError('notEncrypted');

  const saved = await SecureStore.getItemAsync(KEY);
  const key = saved ?? (await newKey());
  await db.execAsync(`PRAGMA key = "x'${key}'"`);
  try {
    await db.getFirstAsync('select count(*) from sqlite_master'); // the first read is what tests the key
  } catch (cause) {
    throw new StorageError('locked', { cause });
  }
  // Kept only once it is known to fit, and before the first write: data without its key would be lost.
  if (!saved) await SecureStore.setItemAsync(KEY, key);
}

async function update(db: SQLiteDatabase) {
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  for (let version = row?.user_version ?? 0; version < steps.length; version++) {
    await db.execAsync(`begin; ${steps[version]}; PRAGMA user_version = ${version + 1}; commit;`);
  }
}

/** Opens the encrypted database, the only place on the phone where the app stores data. */
export async function openStorage() {
  let db: SQLiteDatabase | undefined;
  try {
    db = await openDatabaseAsync('climact.db');
    await unlock(db);
    await update(db);
  } catch (error) {
    await db?.closeAsync().catch(() => {});
    throw error instanceof StorageError ? error : new StorageError('failed', { cause: error });
  }
  return keeper(db);
}

// Downloading takes a while, and the person can sign out meanwhile. What arrives after that is not stored.
const stillSignedIn = "exists (select 1 from kept where name = 'account' and json_extract(value, '$.id') = ?)";

// The questions of answers that are still here stay too, or nobody could read or finish them.
const unused = 'id not in (select version from submissions)';

/** Answers on this phone. "site", "answers" and "title" as they will be sent; answers and title are JSON. */
export type Submission = {
  id: string;
  project: string;
  form: string;
  version: string;
  title: string;
  site: string | null;
  answers: string;
  state: 'draft' | 'waiting' | 'photos' | 'refused';
  changed_at: string;
  corrects: number | null;
  reason: Refused | null;
};
export type Refused = 'sentBefore' | 'closed' | 'forbidden' | 'site' | 'invalid' | 'photos';
export type Finished = Pick<Submission, 'id' | 'version' | 'site' | 'answers' | 'changed_at' | 'corrects'> & { collected_at: string };
export type Photo = { id: string; question: string; preview: string };

const keeper = (db: SQLiteDatabase) => ({
  // Small named values. The names match what the Supabase client expects of a store.
  async getItem(name: string) {
    const row = await db.getFirstAsync<{ value: string }>('select value from kept where name = ?', name);
    return row?.value ?? null;
  },
  async setItem(name: string, value: string) {
    await db.runAsync('insert into kept values (?, ?) on conflict (name) do update set value = excluded.value', name, value);
  },
  async removeItem(name: string) {
    await db.runAsync('delete from kept where name = ?', name);
  },
  /** What this person may see now takes the place of what was there. Questions that are no longer listed go with it. */
  async saveWork(person: string, work: string, versions: string[]) {
    await db.runAsync(
      `insert into kept select 'work', ? where ${stillSignedIn} on conflict (name) do update set value = excluded.value`,
      work, person,
    );
    await db.runAsync(`delete from form_versions where ${unused} and id not in (select value from json_each(?))`, JSON.stringify(versions));
  },
  async saveDefinition(person: string, version: string, definition: string) {
    await db.runAsync(`insert or ignore into form_versions select ?, ? where ${stillSignedIn}`, version, definition, person);
  },
  async saveSent(person: string, sent: string) {
    await db.runAsync(
      `insert into kept select 'sent', ? where ${stillSignedIn} on conflict (name) do update set value = excluded.value`,
      sent, person,
    );
  },
  async definition(version: string) {
    const row = await db.getFirstAsync<{ definition: string }>('select definition from form_versions where id = ?', version);
    return row?.definition ?? null;
  },
  async forgetWork() {
    await db.runAsync("delete from kept where name in ('work', 'sent')");
    await db.runAsync(`delete from form_versions where ${unused}`);
  },
  /** Everything but answers that were not sent: this phone has the only copy. */
  async clear() {
    await db.runAsync('delete from kept');
    await db.runAsync(`delete from form_versions where ${unused}`);
  },
  async submissions(person: string) {
    return db.getAllAsync<Submission>(
      'select id, project, form, version, title, site, answers, state, changed_at, corrects, reason from submissions where person = ? order by changed_at desc',
      person,
    );
  },
  async holdsOthersAnswers(person: string) {
    return !!(await db.getFirstAsync('select 1 from submissions where person <> ? limit 1', person));
  },
  /** Creates the draft or brings it up to date. What is finished is not touched. */
  async saveDraft(person: string, { id, project, form, version, title, site, answers }: Submission) {
    await db.runAsync(
      `insert into submissions (id, person, project, form, version, title, site, answers, changed_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?)
       on conflict (id) do update set site = excluded.site, answers = excluded.answers, changed_at = excluded.changed_at where state = 'draft'`,
      id, person, project, form, version, title, site, answers, new Date().toISOString(),
    );
  },
  /** One statement, so it is either finished or still a draft. Photos of questions that no longer apply leave after it. */
  async finish(id: string, answers: string, photos: string[]) {
    const now = new Date().toISOString();
    await db.runAsync(
      "update submissions set state = 'waiting', answers = ?, changed_at = ?, collected_at = coalesce(collected_at, ?) where id = ? and state = 'draft'",
      answers, now, now, id,
    );
    await db.runAsync('delete from photos where submission = ? and id not in (select value from json_each(?))', id, JSON.stringify(photos));
  },
  async reopen(id: string) {
    await db.runAsync("update submissions set state = 'draft', reason = null where id = ?", id);
  },
  /** Returned answers become a draft here. Photos of theirs that are still on this phone stay. */
  async correct(person: string, { id, project, form, version, title, site, answers, corrects }: Submission, collected: string) {
    await db.runAsync(
      `insert into submissions (id, person, project, form, version, title, site, answers, changed_at, collected_at, corrects) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       on conflict (id) do update set state = 'draft', reason = null, site = excluded.site, answers = excluded.answers, changed_at = excluded.changed_at,
         corrects = excluded.corrects where state in ('photos', 'refused')`,
      id, person, project, form, version, title, site, answers, new Date().toISOString(), collected, corrects,
    );
  },
  /** Finished answers, the oldest first. */
  async waiting(person: string) {
    return db.getAllAsync<Finished>(
      "select id, version, site, answers, changed_at, corrects, collected_at from submissions where person = ? and state = 'waiting' order by collected_at, id",
      person,
    );
  },
  /** The website has the answers. Without photos nothing is left to send, and the copy here goes. Does not touch answers that were opened again meanwhile. */
  async arrived(id: string, changed: string) {
    await db.runAsync("update submissions set state = 'photos', reason = null where id = ? and state = 'waiting' and changed_at = ?", id, changed);
    await this.leaveIfSent(id);
  },
  async refused(id: string, changed: string, reason: Refused) {
    await db.runAsync("update submissions set state = 'refused', reason = ? where id = ? and state in ('waiting', 'photos') and changed_at = ?", reason, id, changed);
  },
  async photosToSend(person: string) {
    return db.getAllAsync<{ id: string; submission: string; question: string; changed_at: string }>(
      `select p.id, p.submission, p.question, s.changed_at from photos p join submissions s on s.id = p.submission
       where s.person = ? and s.state = 'photos' order by s.collected_at, p.rowid`,
      person,
    );
  },
  async photoContent(id: string) {
    return (await db.getFirstAsync<{ content: Uint8Array }>('select content from photos where id = ?', id))?.content;
  },
  async photoArrived(id: string, submission: string) {
    await db.runAsync("delete from photos where id = ? and exists (select 1 from submissions where id = ? and state = 'photos')", id, submission);
    await this.leaveIfSent(submission);
  },
  async leaveIfSent(id: string) {
    await db.runAsync("delete from submissions where id = ? and state = 'photos' and not exists (select 1 from photos where submission = ?)", id, id);
  },
  /** After a stop between two of the steps above. */
  async sweep(person: string) {
    await db.runAsync("delete from submissions where person = ? and state = 'photos' and not exists (select 1 from photos where submission = submissions.id)", person);
  },
  async discard(id: string) {
    await db.runAsync('delete from submissions where id = ?', id);
  },
  /** In the order they were added. For a draft, this table decides which photos there are; the answers do not repeat it. */
  async photos(submission: string) {
    return db.getAllAsync<Photo>('select id, question, preview from photos where submission = ? order by rowid', submission);
  },
  async addPhoto(submission: string, { id, question, preview }: Photo, content: Uint8Array) {
    const { changes } = await db.runAsync(
      `insert into photos select ?, ?, ?, ?, ? where exists (select 1 from submissions where id = ? and state = 'draft')
         and (select count(*) from photos where submission = ? and question = ?) < ${mostPhotos}`,
      id, submission, question, content, preview, submission, submission, question,
    );
    if (!changes) throw new Error('photo not wanted');
  },
  async removePhoto(id: string) {
    await db.runAsync('delete from photos where id = ?', id);
  },
});
export type Storage = ReturnType<typeof keeper>;
