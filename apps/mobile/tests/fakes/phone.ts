import { randomBytes, randomUUID } from 'node:crypto';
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
  /** How many more writes succeed before the app is killed or the storage is full. */
  writesLeft: Infinity,
  /** What the camera or the gallery hands over, and what Android kept while the app was closed. */
  shots: [] as string[],
  pending: null as { assets: { uri: string }[] } | null,
  cameraAllowed: true,
  /** Unencrypted copies on the phone. */
  files: new Set<string>(),
  place: { granted: true, on: true, coords: { latitude: 30.5, longitude: 47.8123456, accuracy: 7.2 as number | null } },
  reset() {
    phone.secure.clear();
    phone.disk = newDisk();
    phone.hasCipher = true;
    phone.statements = [];
    phone.failOn = undefined;
    phone.writesLeft = Infinity;
    phone.shots = [];
    phone.pending = null;
    phone.cameraAllowed = true;
    phone.files.clear();
    phone.place = { granted: true, on: true, coords: { latitude: 30.5, longitude: 47.8123456, accuracy: 7.2 } };
  },
  tables: () => phone.disk.file.prepare('select name from sqlite_master').all().map((row) => row.name),
};

export const crypto = { getRandomBytesAsync: async (size: number) => randomBytes(size), randomUUID };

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
      if (phone.writesLeft-- <= 0) throw new Error('killed or full');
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
      async getAllAsync(sql: string, ...values: string[]) {
        readable();
        return disk.file.prepare(sql).all(...values);
      },
      async runAsync(sql: string, ...values: (string | Uint8Array | null)[]) {
        phone.statements.push(sql);
        write();
        return { changes: Number(disk.file.prepare(sql).run(...values).changes) };
      },
      closeAsync: async () => {},
    };
  },
};

const picked = async () => {
  const assets = phone.shots.map((uri) => ({ uri }));
  for (const { uri } of assets) phone.files.add(uri);
  return assets.length ? { canceled: false, assets } : { canceled: true, assets: null };
};
export const imagePicker = {
  requestCameraPermissionsAsync: async () => ({ granted: phone.cameraAllowed }),
  launchCameraAsync: jest.fn(picked),
  launchImageLibraryAsync: jest.fn(picked),
  getPendingResultAsync: async () => phone.pending,
};
export const imageManipulator = {
  SaveFormat: { JPEG: 'jpeg' },
  ImageManipulator: {
    manipulate: (uri: string, { maxWidth }: { maxWidth: number }) => ({
      renderAsync: async () => ({
        saveAsync: async () => {
          if (uri.includes('broken')) throw new Error('cannot decode');
          const small = `ImageManipulator/${uri}@${maxWidth}`;
          phone.files.add(small);
          return { uri: small };
        },
      }),
    }),
  },
};
export const fileSystem = {
  Paths: { cache: '' },
  File: class {
    constructor(readonly uri: string) {}
    bytes = async () => new TextEncoder().encode(this.uri);
    base64 = async () => Buffer.from(this.uri).toString('base64');
    delete = () => void phone.files.delete(this.uri);
  },
  Directory: class {
    constructor(_: string, readonly name: string) {}
    get exists() {
      return [...phone.files].some((file) => file.startsWith(this.name));
    }
    delete = () => {
      for (const file of phone.files) if (file.startsWith(this.name)) phone.files.delete(file);
    };
  },
};
export const location = {
  Accuracy: { Highest: 5 },
  requestForegroundPermissionsAsync: async () => ({ granted: phone.place.granted }),
  hasServicesEnabledAsync: async () => phone.place.on,
  getCurrentPositionAsync: jest.fn(async () => ({ coords: phone.place.coords })),
};
export const datePicker = { __esModule: true, default: () => null, DateTimePickerAndroid: { open: jest.fn() } };
