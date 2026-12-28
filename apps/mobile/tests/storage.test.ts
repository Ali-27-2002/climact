import { phone } from './fakes/phone';
import { openStorage } from '../src/storage';

jest.mock('expo-sqlite', () => jest.requireActual('./fakes/phone').sqlite);
jest.mock('expo-secure-store', () => jest.requireActual('./fakes/phone').secureStore);
jest.mock('expo-crypto', () => ({ getRandomBytesAsync: async (size: number) => jest.requireActual('node:crypto').randomBytes(size) }));

const KEY = 'climact.database-key';
beforeEach(() => phone.reset());

describe('a build without encryption', () => {
  it('stores nothing: no table, no key, not even an attempt to set one', async () => {
    phone.hasCipher = false;
    await expect(openStorage()).rejects.toMatchObject({ problem: 'notEncrypted' });
    expect(phone.tables()).toEqual([]);
    expect(phone.secure.size).toBe(0);
    expect(phone.statements).toEqual(['PRAGMA cipher_version']);
  });
});

describe('the encrypted store', () => {
  it('makes a 256-bit key and keeps it in the secure store', async () => {
    await openStorage();
    expect(phone.secure.get(KEY)).toMatch(/^[0-9a-f]{64}$/);
    expect(phone.disk.key).toBe(`x'${phone.secure.get(KEY)}'`);
  });

  it('sets the key before anything is read or written', async () => {
    await openStorage();
    expect(phone.statements.slice(0, 2)).toEqual(['PRAGMA cipher_version', expect.stringMatching(/^PRAGMA key/)]);
  });

  it('finds everything again after a restart', async () => {
    const first = await openStorage();
    await first.setItem('a', 'مرحبا');
    await first.setItem('a', 'أهلاً');
    const second = await openStorage();
    expect(await second.getItem('a')).toBe('أهلاً');
    await second.removeItem('a');
    expect(await second.getItem('a')).toBeNull();
  });

  it('clears', async () => {
    const storage = await openStorage();
    await storage.setItem('a', '1');
    await storage.setItem('b', '2');
    await storage.clear();
    expect(await storage.getItem('a')).toBeNull();
    expect(await storage.getItem('b')).toBeNull();
  });

  it('adds what a newer version of the app needs, and keeps the rest', async () => {
    await (await openStorage()).setItem('a', '1');
    phone.disk.file.exec('drop table form_versions; PRAGMA user_version = 1'); // as the first version left it
    const storage = await openStorage();
    expect(await storage.getItem('a')).toBe('1');
    expect(await storage.definition('x')).toBeNull();
  });

  it('writes nothing when the key could not be kept, and works on the next start', async () => {
    phone.failOn = 'setItemAsync';
    await expect(openStorage()).rejects.toMatchObject({ problem: 'failed' });
    expect(phone.tables()).toEqual([]);
    phone.failOn = undefined;
    await (await openStorage()).setItem('a', '1');
  });

  it('leaves the data alone when the key is lost, and does not keep a new one', async () => {
    await (await openStorage()).setItem('a', '1');
    const key = phone.secure.get(KEY)!;
    phone.secure.delete(KEY);
    await expect(openStorage()).rejects.toMatchObject({ problem: 'locked' });
    expect(phone.secure.has(KEY)).toBe(false);
    phone.secure.set(KEY, key);
    expect(await (await openStorage()).getItem('a')).toBe('1');
  });
});
