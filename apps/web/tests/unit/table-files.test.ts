import type { Definition, Question } from '@climact/forms';
import ar from '@climact/i18n/ar.json';
import en from '@climact/i18n/en.json';
import { describe, expect, it, test } from 'vitest';
import { asText, decodeText, readCsv, writeCsv } from '../../src/lib/csv';
import { importSchema, inParts, readImport, withIds } from '../../src/lib/import-rules';
import { momentIn, readMoment, writeMoment } from '../../src/lib/local-time';
import { allQuestions, csvRows, type ExportRow, geoJsonOf, questionHeaders, tableOf } from '../../src/lib/table-rules';

const zone = 'Asia/Baghdad';
const id = (n: number) => `7f1d8a52-0c3e-4b52-9d0b-6a3d3c0f6a${10 + n}`;
const q = (key: string, type: Question['type'], text: string, part: Partial<Question> = {}): Question => ({
  key, type, label: { ar: text, en: '' }, required: false, personal: false, min: '', max: '', options: [], showIf: null, ...part,
});
const options = [{ key: 'o4', label: { ar: 'نهر', en: 'River' } }, { key: 'o5', label: { ar: 'بئر', en: 'Well' } }];
const definition: Definition = {
  next: 20,
  questions: [
    q('q1', 'number', 'الحموضة', { required: true, min: '0', max: '14', label: { ar: 'الحموضة', en: 'Acidity' } }),
    q('q2', 'single', 'المصدر', { options }),
    q('q3', 'multiple', 'المصادر', { options: options.map((o) => ({ ...o, key: o.key + '1' })) }),
    q('q6', 'date', 'يوم الحفر', { showIf: { question: 'q2', operator: 'is', value: 'o5' } }),
    q('q7', 'location', 'المكان'),
    q('q8', 'text', 'اسم المزارع', { personal: true }),
    q('q9', 'photo', 'صور', { required: true }),
  ],
};
const names = [ar.data.columns, en.data.columns];
const own = names[0]!;
const about = { definition, sites: [{ id: id(1), code: 'S-01' }], names, own, locale: 'ar', timeZone: zone, now: new Date('2026-12-28T00:00:00Z') };

describe('files of rows', () => {
  it('come back as they were written', () => {
    const rows = [['أ', 'b,c', 'say "x"'], ['1', 'two\nlines', ''], ['', ';', '\tx']];
    for (const separator of [',', ';', '\t'] as const) expect(readCsv(writeCsv(rows, separator))).toEqual([rows[0], rows[1], ['', ';', 'x']]);
  });
  it('cannot carry a formula into a spreadsheet, and lose nothing by it', () => {
    for (const text of ['=1+1', '+964 770', '-x', '@a']) {
      expect(asText(text)).toBe(`'${text}`);
      expect(readCsv(writeCsv([['a', asText(text)]], ','))).toEqual([['a', text]]);
    }
    expect(asText("it's")).toBe("it's");
    expect(readCsv("a,'x")).toEqual([['a', "'x"]]);
  });
  it('are read with any separator, line ending or a line for Excel', () => {
    expect(readCsv('\uFEFFsep=;\r\na;b\r1;"2;3"\n')).toEqual([['a', 'b'], ['1', '2;3']]);
    expect(readCsv('"a,b,c";d\n1;2')).toEqual([['a,b,c', 'd'], ['1', '2']]);
    expect(readCsv('a,b\n\n1,2')).toEqual([['a', 'b'], [''], ['1', '2']]);
    expect(readCsv('a,"b\n1,2')).toBeUndefined();
  });
  it('in an old alphabet are read, and marked as a guess', () => {
    expect(decodeText(new TextEncoder().encode('نهر'))).toEqual({ text: 'نهر', guessed: false });
    expect(decodeText(Uint8Array.from([0xe4, 0xe5, 0xd1]))).toEqual({ text: 'نهر', guessed: true });
    expect(decodeText(Uint8Array.from([0xff, 0xfe, 0x46, 0x06]))).toEqual({ text: 'ن', guessed: false });
  });
});

describe('dates', () => {
  it('are read as people and Excel write them', () => {
    expect(readMoment('2025-06-05')).toEqual({ date: '2025-06-05' });
    expect(readMoment('٢٠٢٥/٦/٥ ١٤:٣٠')).toEqual({ date: '2025-06-05', time: '14:30:00' });
    expect(readMoment('6/5/2025 2:30:10 PM', 'month')).toEqual({ date: '2025-06-05', time: '14:30:10' });
    expect(readMoment('05/06/2025 12:05 ص', 'day')).toEqual({ date: '2025-06-05', time: '00:05:00' });
  });
  it('are never guessed', () => {
    expect(readMoment('5/6/2025')).toBe('order');
    for (const text of ['', 'x', '2025-02-30', '5/6/25', '2025-06-05 25:00', '2025-06-05 13:00 PM', '45813']) expect(readMoment(text, 'day')).toBeUndefined();
    expect(readMoment('13/13/2025', 'day')).toBeUndefined();
  });
  it('follow the zone, also when the clocks change', () => {
    expect(momentIn(zone, { date: '2025-06-05' })).toBe('2025-06-04T21:00:00.000Z');
    expect(momentIn('Europe/Berlin', { date: '2025-03-30', time: '03:30:00' })).toBe('2025-03-30T01:30:00.000Z');
    for (const [timeZone, time] of [[zone, '2025-01-01T21:05:00.000Z'], ['Asia/Tehran', '2025-07-01T00:01:00.000Z'], ['Africa/Cairo', '2025-07-01T00:01:00.000Z']] as const) {
      const moment = readMoment(writeMoment(time, timeZone));
      expect(typeof moment === 'object' && momentIn(timeZone, moment as { date: string })).toBe(time);
    }
  });
});

const row = (part: Partial<ExportRow> = {}): ExportRow => ({
  id: id(0), status: 'مقبولة', collected_at: '2025-06-05T11:30:00Z', received_at: '2025-06-05T11:31:00Z', version: 1, file: null, link: 'https://x', sender: 'سارة',
  site: { code: 'S-01', name: 'هور', restricted: false, geom: { type: 'Point', coordinates: [44, 31] } }, definition,
  answers: { q1: '7.5', q2: 'o5', q3: ['o41', 'o51'], q6: '2024-01-02', q7: { latitude: '31.5', longitude: '47.25', accuracy: '6', source: 'device' }, q8: '=علي', q9: [id(5)] },
  ...part,
});
const settings = { questions: definition.questions, locale: 'ar', names, own, timeZone: zone, personal: false };
const cell = (table: ReturnType<typeof tableOf>, header: string) => table.rows[0]![table.headers.indexOf(header)];

describe('a download', () => {
  it('leaves out personal answers and senders unless they are asked for', () => {
    const table = tableOf([row()], settings);
    expect(table.headers).not.toContain('اسم المزارع');
    expect(table.headers).not.toContain(own.sender);
    expect(JSON.stringify([table, geoJsonOf([row()], settings)])).not.toMatch(/علي|سارة/);
    const all = tableOf([row()], { ...settings, personal: true });
    expect(cell(all, 'اسم المزارع')).toBe('=علي');
    expect(cell(all, own.sender)).toBe('سارة');
    expect(csvRows(all.rows).flat()).toContain("'=علي");
  });
  it('writes answers as people read them', () => {
    const table = tableOf([row()], settings);
    expect([cell(table, 'الحموضة'), cell(table, 'المصدر'), cell(table, 'المصادر'), cell(table, own.collectedAt)]).toEqual([7.5, 'بئر', 'نهر | بئر', '2025-06-05 14:30']);
    expect(cell(table, `المكان · ${own.latitude}`)).toBe(31.5);
    expect(cell(table, own.doubtful)).toBe('');
    expect(cell(tableOf([row({ answers: { q1: '99' } })], settings), own.doubtful)).toBe('الحموضة | صور');
  });
  it('does not give a restricted site away', () => {
    const hidden = row({ site: { ...row().site!, restricted: true } });
    expect(cell(tableOf([hidden], settings), `المكان · ${own.latitude}`)).toBe('');
    expect(geoJsonOf([hidden], settings).features[0]!.geometry).toBeNull();
    expect(JSON.stringify(geoJsonOf([hidden], settings))).not.toMatch(/31\.5|47\.25|\[44,31\]/);
    expect(geoJsonOf([hidden], { ...settings, personal: true }).features[0]!.geometry).toEqual({ type: 'Point', coordinates: [47.25, 31.5] });
  });
  it('says where the place on the map comes from', () => {
    const [answered, atSite, nowhere] = geoJsonOf([row(), row({ answers: { q1: '7' } }), row({ answers: { q1: '7' }, site: undefined })], settings).features;
    expect([answered!.geometry, answered!.properties[own.placeFrom]]).toEqual([{ type: 'Point', coordinates: [47.25, 31.5] }, 'المكان']);
    expect([atSite!.geometry, atSite!.properties[own.placeFrom]]).toEqual([{ type: 'Point', coordinates: [44, 31] }, own.siteName]);
    expect([nowhere!.geometry, nowhere!.properties[own.placeFrom]]).toEqual([null, null]);
  });
  it('holds the questions of all versions; once personal is always personal', () => {
    const older = { next: 9, questions: [q('q1', 'number', 'pH', { personal: true }), q('q5', 'text', 'قديم')] };
    const merged = allQuestions([definition, older]);
    expect(merged.map(({ key }) => key)).toEqual([...definition.questions.map(({ key }) => key), 'q5']);
    expect(merged[0]).toMatchObject({ label: { ar: 'الحموضة' }, personal: true });
  });
  it('tells columns apart that are called the same', () => {
    const headers = questionHeaders([q('q1', 'text', 'ملاحظة'), q('q2', 'text', 'ملاحظة '), q('q3', 'text', 'الحالة'), q('q4', 'text', 'لون')], 'ar', names);
    expect([...headers.values()]).toEqual(['ملاحظة [q1]', 'ملاحظة [q2]', 'الحالة [q3]', 'لون']);
  });
});

const read = (text: string, part = {}) => readImport(readCsv(text)!, { ...about, ...part });
describe('an import', () => {
  test.each(['ar', 'en'])('takes back what was downloaded (%s)', (locale) => {
    const mine = locale === 'ar' ? names[0]! : names[1]!;
    const table = tableOf([row()], { ...settings, locale, own: mine, personal: true });
    const found = readImport(readCsv(writeCsv(csvRows([table.headers, ...table.rows]), ';'))!, { ...about, locale, own: mine });
    expect([found.problem, found.wrong]).toEqual([undefined, []]);
    const answers = Object.fromEntries(Object.entries(row().answers).filter(([key]) => key !== 'q9'));
    expect(found.rows).toEqual([{ reference: id(0), site: id(1), collected_at: '2025-06-05T11:30:00.000Z', answers }]);
    expect(found.without).toEqual(['صور']);
  });
  it('explains every row that does not fit, with its number', () => {
    const found = read(
      `تاريخ الملء,Acidity,المصدر,يوم الحفر,رمز الموقع,المكان · latitude,ملاحظات\n` +
        `2025-06-05,7,نهر,,s-01,,x\n\n2025-06-05,99,,,,,\n,7,,,,,\n2030-01-01,7,,,,,\n2025-06-05,"7,5",بحر,,S-9,,\n2025-06-05,7,نهر,2024-01-01,,,\n2025-06-05,7,,,,31,\n2025-06-05,7,,,,,,زائد\n2025-06-05,,,,,,`,
    );
    expect(found.rows).toHaveLength(1);
    expect(found.rows[0]!.site).toBe(id(1));
    expect(found.unused).toEqual(['ملاحظات']);
    expect(found.wrongRows).toBe(8);
    expect(found.wrong.map(({ line, problem }) => `${line} ${problem}`)).toEqual([
      '4 limits', '5 moment', '6 future', '7 option', '7 site', '7 number', '8 hidden', '9 place', '10 extra', '11 required',
    ]);
  });
  it('tells everything that is wrong with a row at once, and nothing that only follows from it', () => {
    const wrong = (row: string) =>
      read(`تاريخ الملء,رمز الموقع,الحموضة,المصدر,يوم الحفر,المكان · خط العرض,المكان · خط الطول\n${row}`).wrong.map(({ header, problem }) => `${header} ${problem}`);
    expect(wrong('x,S-9,99,,,,')).toEqual(['تاريخ الملء moment', 'رمز الموقع site', 'الحموضة limits']);
    expect(wrong('2025-06-05,S-9,,,,,')).toEqual(['رمز الموقع site', 'الحموضة required']);
    expect(wrong('2025-06-05,,7,بحر,2024-01-01,,')).toEqual(['المصدر option']);
    expect(wrong('2025-06-05,,7,,,x,44')).toEqual(['المكان · خط العرض place']);
  });
  it('asks how dates are written instead of guessing', () => {
    const text = 'تاريخ الملء,الحموضة\n5/6/2025,7\n';
    expect(read(text)).toMatchObject({ needsOrder: true, rows: [], wrong: [{ line: 2, problem: 'order' }] });
    expect(read(text, { order: 'day' }).rows[0]!.collected_at).toBe('2025-06-04T21:00:00.000Z');
    expect(read(text, { order: 'month' }).rows[0]!.collected_at).toBe('2025-05-05T21:00:00.000Z');
  });
  it('refuses a file that cannot be understood', () => {
    expect(read('').problem).toBe('empty');
    expect(read('تاريخ الملء,الحموضة\n,\n').problem).toBe('empty');
    expect(read('الحموضة\n7').problem).toBe('noDate');
    expect(read('تاريخ الملء,x\n2025-06-05,7').problem).toBe('noQuestion');
    expect(read('تاريخ الملء,الحموضة,acidity\n2025-06-05,7,8')).toMatchObject({ problem: 'twice', about: 'acidity' });
    expect(read(`تاريخ الملء,الحموضة\n${'2025-06-05,7\n'.repeat(5001)}`).problem).toBe('tooMany');
  });
  it('gives equal content equal ids, and equal rows in one file their own', async () => {
    const { rows } = read('تاريخ الملء,الحموضة\n2025-06-05,7\n2025-06-05,7\n2025-06-05,8');
    const [first, second] = [await withIds('f', rows), await withIds('f', rows)];
    expect(first).toEqual(second);
    expect(new Set(first.map((one) => one.id)).size).toBe(3);
    expect((await withIds('g', rows))[0]!.id).not.toBe(first[0]!.id);
    expect(importSchema.safeParse({ version: id(0), file: 'x.csv', rows: JSON.stringify(first) }).success).toBe(true);
    expect(inParts(Array(250).fill('x')).map((part) => part.length)).toEqual([100, 100, 50]);
    expect(inParts(Array(3).fill('x'.repeat(200_000)))).toHaveLength(3);
  });
});
