import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it, test } from 'vitest';
import { cleanFileName, fileProblem, fileTypes, maxFileBytes, typeOf } from '../../src/lib/document-rules';

test.each([
  ['report.pdf', 'application/pdf'],
  ['تقرير نهائي.DOCX', fileTypes.docx],
  ['a.b.jpeg', 'image/jpeg'],
])('knows the type of %s', (name, type) => expect(typeOf(name)).toBe(type));

test.each(['program.exe', 'page.html', 'picture.svg', 'pdf', '.pdf', 'report.pdf.exe', 'x.constructor', 'report.pdf '])(
  'refuses "%s"', (name) => expect(typeOf(name)).toBeUndefined(),
);

it('explains what is wrong with a file', () => {
  expect(fileProblem(undefined)).toBe('missing');
  expect(fileProblem({ name: 'a.exe', size: 1 })).toBe('type');
  expect(fileProblem({ name: 'a.pdf', size: 0 })).toBe('empty');
  expect(fileProblem({ name: 'a.pdf', size: maxFileBytes + 1 })).toBe('tooLarge');
  expect(fileProblem({ name: `${'a'.repeat(252)}.pdf`, size: 1 })).toBe('name');
  expect(fileProblem({ name: 'a.pdf', size: maxFileBytes })).toBeUndefined();
});

it('is not fooled by characters that turn the name around', () => {
  expect(cleanFileName('invoice\u202Efdp.exe')).toBe('invoicefdp.exe');
  expect(cleanFileName(' a\nb.pdf ')).toBe('ab.pdf');
});

it('the storage bucket has the same limits', () => {
  const sql = readFileSync(join(import.meta.dirname, '../../../../supabase/migrations/20261222190000_documents.sql'), 'utf8');
  const bucket = sql.match(/insert into storage\.buckets[^;]+;/)![0];
  expect(bucket).toContain(`false, ${maxFileBytes}, array[`);
  expect([...bucket.matchAll(/^ {2}'(.+?)',?$/gm)].map(([, type]) => type)).toEqual([...new Set(Object.values(fileTypes))]);
});
