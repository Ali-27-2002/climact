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
    await db.runAsync('delete from form_versions where id not in (select value from json_each(?))', JSON.stringify(versions));
  },
  async saveDefinition(person: string, version: string, definition: string) {
    await db.runAsync(`insert or ignore into form_versions select ?, ? where ${stillSignedIn}`, version, definition, person);
  },
  async definition(version: string) {
    const row = await db.getFirstAsync<{ definition: string }>('select definition from form_versions where id = ?', version);
    return row?.definition ?? null;
  },
  async forgetWork() {
    await db.runAsync("delete from kept where name = 'work'");
    await db.runAsync('delete from form_versions');
  },
  async clear() {
    await db.runAsync('delete from kept');
    await db.runAsync('delete from form_versions');
  },
});
export type Storage = ReturnType<typeof keeper>;
