import { z } from 'zod';

/** Kinds of files that are accepted, by the ending of their name. The storage bucket repeats this list. */
export const fileTypes: Record<string, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  csv: 'text/csv',
  txt: 'text/plain',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  heic: 'image/heic',
  geojson: 'application/geo+json',
  kml: 'application/vnd.google-earth.kml+xml',
};
export const maxFileBytes = 25 * 1024 * 1024;

export type FileProblem = 'missing' | 'empty' | 'tooLarge' | 'type' | 'name';
export type DocumentProblem = FileProblem | 'denied' | 'unavailable' | 'interrupted';

/** Without characters that are invisible or turn the reading direction, which can disguise the real ending. */
export const cleanFileName = (name: string) =>
  name.replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim();

/** The browser's own idea of the type depends on the programs installed, so the ending decides. */
export const typeOf = (name: string): string | undefined => {
  const ending = name.match(/[^.]\.([a-z]+)$/i)?.[1]!.toLowerCase();
  return ending && Object.hasOwn(fileTypes, ending) ? fileTypes[ending] : undefined;
};

export function fileProblem(file: { name: string; size: number } | null | undefined): FileProblem | undefined {
  if (!file?.name) return 'missing';
  const name = cleanFileName(file.name);
  if (!typeOf(name)) return 'type';
  if (name.length > 255) return 'name';
  if (!file.size) return 'empty';
  if (file.size > maxFileBytes) return 'tooLarge';
}

export const documentChange = z.object({ document: z.uuid(), do: z.enum(['restrict', 'open', 'remove']) });
