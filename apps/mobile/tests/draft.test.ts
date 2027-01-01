import { draftKeeper } from '../src/draft';
import { recoverPhotos, takePhotos } from '../src/photos';
import { openStorage, type Submission } from '../src/storage';
import { imagePicker, phone } from './fakes/phone';

jest.mock('expo-sqlite', () => jest.requireActual('./fakes/phone').sqlite);
jest.mock('expo-secure-store', () => jest.requireActual('./fakes/phone').secureStore);
jest.mock('expo-crypto', () => jest.requireActual('./fakes/phone').crypto);
jest.mock('expo-image-picker', () => jest.requireActual('./fakes/phone').imagePicker);
jest.mock('expo-image-manipulator', () => jest.requireActual('./fakes/phone').imageManipulator);
jest.mock('expo-file-system', () => jest.requireActual('./fakes/phone').fileSystem);

const sara = 'sara';
const blank: Submission = { id: 's1', project: 'p', form: 'f', version: 'v', title: '{}', site: null, answers: '{}', state: 'draft', changed_at: '', corrects: null, reason: null };
const typed = (text: string) => JSON.stringify({ q1: text });
beforeEach(() => phone.reset());

describe('a draft', () => {
  it('is never overwritten by an older state, however slow the phone', async () => {
    const storage = await openStorage();
    const draft = draftKeeper(storage, sara, blank);
    const writes = jest.spyOn(storage, 'saveDraft');
    await Promise.all(['ن', 'نه', 'نهر'].map((text) => draft.save({ answers: typed(text) })));
    expect((await storage.submissions(sara)).map(({ answers }) => answers)).toEqual([typed('نهر')]);
    expect(writes).toHaveBeenCalledTimes(2); // the middle one was already out of date
  });

  it('says when it could not be stored, and stores everything with the next change', async () => {
    const storage = await openStorage();
    const draft = draftKeeper(storage, sara, blank);
    phone.writesLeft = 0;
    await expect(draft.save({ answers: typed('نهر') })).rejects.toThrow();
    phone.writesLeft = Infinity;
    await draft.save({ site: 'x' });
    expect(await storage.submissions(sara)).toMatchObject([{ answers: typed('نهر'), site: 'x' }]);
  });

  it('takes nothing after it was closed, because it may be open again with newer answers', async () => {
    const storage = await openStorage();
    const before = draftKeeper(storage, sara, blank);
    await before.save({ answers: typed('أول') });
    await before.close();
    const again = draftKeeper(storage, sara, (await storage.submissions(sara))[0]!);
    await again.save({ answers: typed('ثانٍ') });
    await before.save({ answers: typed('متأخر') });
    expect(await storage.submissions(sara)).toMatchObject([{ answers: typed('ثانٍ') }]);
  });

  it('is not changed once it is finished', async () => {
    const storage = await openStorage();
    const draft = draftKeeper(storage, sara, blank);
    await draft.save({ answers: typed('نهر') });
    await storage.finish('s1', typed('نهر'), []);
    await draft.save({ answers: typed('بئر') });
    expect(await storage.submissions(sara)).toMatchObject([{ answers: typed('نهر'), state: 'waiting' }]);
  });
});

describe('photos', () => {
  const begin = async () => {
    const storage = await openStorage();
    await draftKeeper(storage, sara, blank).save({});
    return storage;
  };

  it('are kept in the encrypted database only, small, in the order they were chosen', async () => {
    const storage = await begin();
    phone.shots = ['ImagePicker/a', 'ImagePicker/b'];
    expect(await takePhotos(storage, 's1', 'q1', 'library', 5)).toBeUndefined();
    const rows = phone.disk.file.prepare('select content from photos order by rowid').all();
    expect(rows.map(({ content }) => new TextDecoder().decode(content as Uint8Array))).toEqual(['ImageManipulator/ImagePicker/a@2048', 'ImageManipulator/ImagePicker/b@2048']);
    expect(await storage.photos('s1')).toHaveLength(2);
    expect([...phone.files]).toEqual([]);
  });

  it('are never more than five for a question, and a gallery that gives more is told on', async () => {
    const storage = await begin();
    phone.shots = Array.from({ length: 7 }, (_, index) => `ImagePicker/${index}`);
    expect(await takePhotos(storage, 's1', 'q1', 'library', 5)).toBe('tooMany');
    expect(await takePhotos(storage, 's1', 'q1', 'library', 1)).toBe('notStored');
    expect(await storage.photos('s1')).toHaveLength(5);
  });

  it.each([
    ['a file that is no picture', 'unreadable', () => (phone.shots = ['ImagePicker/broken', 'ImagePicker/good'])],
    ['a camera that is not allowed', 'refused', () => (phone.cameraAllowed = false)],
  ])('explains %s', async (_, trouble, prepare) => {
    const storage = await begin();
    prepare();
    expect(await takePhotos(storage, 's1', 'q1', 'camera', 5)).toBe(trouble);
    expect(await storage.photos('s1')).toHaveLength(trouble === 'unreadable' ? 1 : 0);
    expect([...phone.files]).toEqual([]);
  });

  it('arrive at the next start if Android closed the app while the camera was in front', async () => {
    const storage = await begin();
    imagePicker.launchCameraAsync.mockImplementationOnce(() => new Promise(() => {})); // never comes back
    void takePhotos(storage, 's1', 'q7', 'camera', 5);
    await new Promise((resolve) => setTimeout(resolve, 20));
    phone.files.add('ImagePicker/late');
    phone.pending = { assets: [{ uri: 'ImagePicker/late' }] };
    const next = await openStorage();
    await recoverPhotos(next);
    expect(await next.photos('s1')).toMatchObject([{ question: 'q7' }]);
    expect([...phone.files]).toEqual([]);
    await recoverPhotos(next);
    expect(await next.photos('s1')).toHaveLength(1);
  });

  it('leave with their draft', async () => {
    const storage = await begin();
    phone.shots = ['ImagePicker/a'];
    await takePhotos(storage, 's1', 'q1', 'camera', 5);
    await storage.discard('s1');
    expect(phone.disk.file.prepare('select count(*) as n from photos').get()).toMatchObject({ n: 0 });
  });
});

describe('MOB-2: the app is killed', () => {
  /** Fills in a form and notes, after each step, what the person was entitled to believe is safe. */
  async function session(safe: { answers: string; photos: number; finished: boolean }) {
    const storage = await openStorage();
    const draft = draftKeeper(storage, sara, blank);
    for (const text of ['ن', 'نه', 'نهر']) {
      await draft.save({ answers: typed(text) });
      safe.answers = typed(text);
    }
    for (const photo of ['a', 'b']) {
      phone.shots = [`ImagePicker/${photo}`];
      if (await takePhotos(storage, 's1', 'q2', 'camera', 5)) throw new Error('stopped');
      safe.photos++;
    }
    const ids = (await storage.photos('s1')).map(({ id }) => id);
    await storage.finish('s1', JSON.stringify({ q1: 'نهر', q2: ids }), ids);
    safe.finished = true;
  }

  it('at any write: at most the last step is lost, and nothing is there twice', async () => {
    await openStorage();
    const key = [...phone.secure];
    const file = () => phone.disk.file.prepare('select id, answers, state from submissions').all() as Submission[];
    let stops = 0;
    for (let writes = 0; ; writes++) {
      phone.reset();
      for (const [name, value] of key) phone.secure.set(name, value);
      await openStorage();
      phone.writesLeft = writes;
      const safe = { answers: '', photos: 0, finished: false };
      const whole = await session(safe).then(() => true, () => false);
      phone.writesLeft = Infinity;
      const storage = await openStorage(); // the next start
      const rows = file();
      expect(rows.length).toBeLessThanOrEqual(1);
      if (safe.answers) expect(rows).toHaveLength(1);
      const [row] = rows;
      const photos = await storage.photos('s1');
      expect(photos.length - safe.photos).toBeGreaterThanOrEqual(0);
      expect(photos.length - safe.photos).toBeLessThanOrEqual(1);
      if (row && row.state === 'draft') expect(row.answers.length).toBeGreaterThanOrEqual(safe.answers.length);
      if (row && row.state === 'waiting') expect(JSON.parse(row.answers).q2).toEqual(photos.map(({ id }) => id));
      if (safe.finished) expect(row!.state).toBe('waiting');
      if (whole) break;
      stops++;
    }
    expect(stops).toBeGreaterThan(8);
  });
});
