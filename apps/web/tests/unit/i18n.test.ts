import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import ar from '@climact/i18n/ar.json';
import en from '@climact/i18n/en.json';
import { describe, expect, it } from 'vitest';

function flatten(node: object, prefix = ''): [string, string][] {
  return Object.entries(node).flatMap(([key, value]) =>
    typeof value === 'string' ? [[prefix + key, value] as [string, string]] : flatten(value, `${prefix}${key}.`),
  );
}
const placeholders = (text: string) => (text.match(/\{\w+/g) ?? []).sort();

describe('translations', () => {
  const english = new Map(flatten(en));
  const arabic = new Map(flatten(ar));

  it('has the same keys in both languages', () => {
    expect([...arabic.keys()].sort()).toEqual([...english.keys()].sort());
  });
  it.each([...english.keys()])('%s is filled in and uses the same placeholders', (key) => {
    expect(arabic.get(key)?.trim()).toBeTruthy();
    expect(english.get(key)?.trim()).toBeTruthy();
    expect(placeholders(arabic.get(key)!)).toEqual(placeholders(english.get(key)!));
  });
});

describe('right-to-left', () => {
  // Physical sides break the mirrored layout; use start/end (ms-, pe-, text-start, border-s).
  const physical =
    /["'\s:](-?(ml|mr|pl|pr|left|right|border-l|border-r|rounded-[lr])-|text-(left|right)\b|float-(left|right)\b)/;
  const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.tsx'));

  it('recognises physical classes', () => {
    expect(physical.test('className="flex ml-4"')).toBe(true);
    expect(physical.test('className="md:text-left"')).toBe(true);
    expect(physical.test('className="ms-4 text-start"')).toBe(false);
  });
  it.each(files)('%s uses logical sides only', (file) => {
    expect(readFileSync(join('src', file), 'utf8')).not.toMatch(physical);
  });
});
