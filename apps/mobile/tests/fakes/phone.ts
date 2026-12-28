import { DatabaseSync } from 'node:sqlite';

const newDisk = () => ({ file: new DatabaseSync(':memory:'), key: undefined as string | undefined });

/**
 * Stands in for the parts of the phone that Node does not have. SQL runs on real SQLite. Encryption is imitated:
 * a key is remembered, and a different one makes reading fail, as SQLCipher does.
 */
export const phone = {
  secure: new Map<string, string>(),
  disk: newDisk(),
  hasCipher: true,
  statements: [] as string[],
  failOn: undefined as string | undefined,
  reset() {
    phone.secure.clear();
    phone.disk = newDisk();
    phone.hasCipher = true;
    phone.statements = [];
    phone.failOn = undefined;
  },
  tables: () => phone.disk.file.prepare('select name from sqlite_master').all().map((row) => row.name),
};

export const secureStore = {
  getItemAsync: async (name: string) => phone.secure.get(name) ?? null,
  setItemAsync: async (name: string, value: string) => {
    if (phone.failOn === 'setItemAsync') throw new Error('secure store');
    phone.secure.set(name, value);
  },
};

export const sqlite = {
  openDatabaseAsync: async () => {
    const disk = phone.disk; // work left over from an earlier test stays on that test's disk
    let key: string | undefined;
    const readable = () => {
      if (disk.key && disk.key !== key) throw new Error('file is not a database');
    };
    const write = () => {
      readable();
      disk.key ??= key;
    };
    return {
      async getFirstAsync(sql: string, ...values: string[]) {
        phone.statements.push(sql);
        if (sql === 'PRAGMA cipher_version') return phone.hasCipher ? { cipher_version: '4.10.0 community' } : null;
        readable();
        return disk.file.prepare(sql).get(...values) ?? null;
      },
      async execAsync(sql: string) {
        phone.statements.push(sql);
        const typed = /^PRAGMA key = "(.*)"$/.exec(sql)?.[1];
        if (typed) return void (key = typed);
        write();
        disk.file.exec(sql);
      },
      async runAsync(sql: string, ...values: string[]) {
        phone.statements.push(sql);
        write();
        disk.file.prepare(sql).run(...values);
      },
      closeAsync: async () => {},
    };
  },
};
