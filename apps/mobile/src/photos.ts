import { randomUUID } from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import type { Storage } from './storage';

export type PhotoSource = 'camera' | 'library';
export type PhotoTrouble = 'refused' | 'unreadable' | 'notStored' | 'tooMany';

const longestSide = 2048; // the same as on the website
const options = { mediaTypes: ['images'], quality: 1, exif: false } satisfies ImagePicker.ImagePickerOptions;

async function drawn<T>(uri: string, side: number, compress: number, read: (file: File) => Promise<T>) {
  const image = await ImageManipulator.manipulate(uri, { maxWidth: side, maxHeight: side }).renderAsync();
  const { uri: small } = await image.saveAsync({ format: SaveFormat.JPEG, compress });
  const file = new File(small);
  try {
    return await read(file);
  } finally {
    file.delete();
  }
}

/** Drawing a photo anew makes it small, and leaves out what the camera wrote into it, such as where it was taken. */
async function keep(storage: Storage, submission: string, question: string, uri: string): Promise<PhotoTrouble | undefined> {
  let content: Uint8Array, preview: string;
  try {
    content = await drawn(uri, longestSide, 0.85, (file) => file.bytes());
    preview = `data:image/jpeg;base64,${await drawn(uri, 320, 0.7, (file) => file.base64())}`;
  } catch {
    return 'unreadable';
  }
  try {
    await storage.addPhoto(submission, { id: randomUUID(), question, preview }, content);
  } catch {
    return 'notStored';
  }
}

/** The camera and the gallery leave copies outside the encrypted database. */
function removeCopies() {
  for (const name of ['ImagePicker', 'ImageManipulator']) {
    try {
      const folder = new Directory(Paths.cache, name);
      if (folder.exists) folder.delete();
    } catch {
      // tried again at the next photo and the next start
    }
  }
}

// Android may close the app while the camera is in front. This note says where the photo belongs.
const ASKED = 'camera';

/** Asks for photos and stores them, one after the other: several large ones at once can be too much for a phone. */
export async function takePhotos(storage: Storage, submission: string, question: string, source: PhotoSource, free: number): Promise<PhotoTrouble | undefined> {
  try {
    if (source === 'camera' && !(await ImagePicker.requestCameraPermissionsAsync()).granted) return 'refused';
    await storage.setItem(ASKED, JSON.stringify({ submission, question }));
    const { assets } =
      source === 'camera'
        ? await ImagePicker.launchCameraAsync(options)
        : await ImagePicker.launchImageLibraryAsync({ ...options, allowsMultipleSelection: free > 1, selectionLimit: free, orderedSelection: true });
    let trouble: PhotoTrouble | undefined = (assets?.length ?? 0) > free ? 'tooMany' : undefined; // not every gallery keeps to the limit
    for (const { uri } of assets?.slice(0, free) ?? []) trouble = (await keep(storage, submission, question, uri)) ?? trouble;
    return trouble;
  } catch {
    return 'unreadable';
  } finally {
    await storage.removeItem(ASKED).catch(() => {});
    removeCopies();
  }
}

/** At the start of the app: saves a photo that was taken while Android had closed it. */
export async function recoverPhotos(storage: Storage) {
  try {
    const asked = await storage.getItem(ASKED);
    if (!asked) return;
    const { submission, question } = JSON.parse(asked);
    const result = await ImagePicker.getPendingResultAsync();
    if (result && 'assets' in result) for (const { uri } of result.assets ?? []) await keep(storage, submission, question, uri);
    await storage.removeItem(ASKED);
  } catch {
    // the draft itself is safe, and shows which photos it has
  } finally {
    removeCopies();
  }
}
