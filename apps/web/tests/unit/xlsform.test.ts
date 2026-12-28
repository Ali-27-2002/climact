import { definitionSchema, problemsOf } from '@climact/forms';
import { describe, expect, it } from 'vitest';
import { readXlsForm } from '../../src/lib/xlsform';

const header = ['type', 'name', 'label', 'required', 'relevant', 'constraint'];
const choices = [
  ['list_name', 'name', 'label'],
  ['src', 'river', 'نهر'],
  ['src', 'well', 'Well'],
  ['yn', '1', 'Yes'],
  ['yn', '0', 'No'],
];
const read = (rows: string[][], more: Record<string, string[][]> = {}) => {
  const form = readXlsForm({ survey: [header, ...rows], choices, ...more });
  expect(definitionSchema.safeParse(form.definition).success).toBe(true);
  return form;
};
const source = ['select_one src', 'source', 'Source', 'yes'];
const one = (row: string[], before = [source]) => {
  const form = read([...before, row]);
  return { q: form.definition.questions.at(-1)!, notes: form.notes, all: form.definition.questions };
};

describe('an XLSForm', () => {
  it('becomes a form that can be published', () => {
    const { definition, notes, title } = read(
      [
        source,
        ['select_multiple src', 'uses', 'Uses'],
        ['decimal', 'ph', 'Acidity', 'TRUE', "${source} = 'well'", '. >= 0 and . <= 14'],
        ['date', 'day', 'Day', 'no', '', ". >= date('2020-01-01')"],
        ['geopoint', 'place', 'Place', 'true()'],
        ['image', 'photo', 'Photo'],
        ['text', 'note', 'ملاحظة'],
      ],
      { settings: [['form_title'], ['Wells']] },
    );
    expect(title).toBe('Wells');
    expect(notes).toEqual({});
    expect(problemsOf(definition)).toEqual([]);
    expect(definition.questions.map(({ type }) => type)).toEqual(['single', 'multiple', 'number', 'date', 'location', 'photo', 'text']);
    const [first, , ph, day, , , note] = definition.questions;
    expect(first!.options.map(({ label }) => label)).toEqual([{ ar: 'نهر', en: '' }, { ar: '', en: 'Well' }]);
    expect(ph).toMatchObject({ required: true, min: '0', max: '14', showIf: { question: first!.key, operator: 'is', value: first!.options[1]!.key } });
    expect(day).toMatchObject({ required: false, min: '2020-01-01', max: '' });
    expect(note!.label).toEqual({ ar: 'ملاحظة', en: '' });
  });

  it('names every question that is left out', () => {
    const { definition, notes } = read([
      source,
      ['note', 'hello', 'Welcome'], ['geoshape', 'field', 'Field'], ['constructor', 'odd', 'Odd'], ['start', 'start'], ['rank src', 'r', 'Rank'],
      ['begin repeat', 'people', 'People'], ['text', 'person', 'Person'], ['begin_group', 'g', 'Inner'], ['text', 'age', 'Age'], ['end_group'], ['end repeat'],
      ['begin_group', 'b', 'Section B'], ['text', 'last', 'Last'], ['end_group'],
    ]);
    expect(definition.questions).toHaveLength(2);
    expect(notes).toEqual({
      type: ['Welcome (note)', 'Field (geoshape)', 'Odd (constructor)', 'Rank (rank src)'],
      automatic: ['start'], repeat: ['People (begin repeat)', 'Person', 'Age'], group: ['Section B'],
    });
  });

  it.each([
    ["${source} = 'well'", 'is'], ['${source}="well"', 'is'], ["selected(${source}, 'well')", 'is'], ['( ${source} = ‘well’ )', 'is'],
    ["${source} != 'well'", 'is_not'], ["not(selected(${source}, 'well'))", 'is_not'], ["not(${source} != 'well')", 'is'],
  ])('takes over the condition %s', (relevant, operator) => {
    const { q, all, notes } = one(['text', 'x', 'X', 'yes', relevant]);
    expect(q.showIf).toEqual({ question: all[0]!.key, operator, value: all[0]!.options[1]!.key });
    expect([q.required, notes]).toEqual([true, {}]);
  });
  it.each([
    "${source} = 'well' or ${source} = 'river'", "${source} = 'sea'", "${gone} = 'well'", "not(${source} = 'well') and (1 = 1)", "count(${source}) > 1", '${source}',
  ])('says so if it cannot take over %s, and then forces nobody to answer', (relevant) => {
    const { q, notes } = one(['text', 'x', 'X', 'yes', relevant]);
    expect([q.showIf, q.required, notes]).toEqual([null, false, { condition: ['X'] }]);
  });
  it('compares numbers exactly or not at all', () => {
    const from = (type: string, relevant: string) => one(['text', 'x', 'X', '', relevant], [[type, 'n', 'N']]);
    expect(from('integer', '${n} > 4').q.showIf).toMatchObject({ operator: 'at_least', value: '5' });
    expect(from('int', "${n} < '4'").q.showIf).toMatchObject({ operator: 'at_most', value: '3' });
    expect(from('int', '${n} < 4').q.showIf).toMatchObject({ operator: 'at_most', value: '3' });
    expect(from('decimal', '${n} >= 0.5').q.showIf).toMatchObject({ operator: 'at_least', value: '0.5' });
    expect(from('decimal', '${n} > 4').notes.condition).toEqual(['X']);
    expect(from('decimal', '${n} = 4').notes.condition).toEqual(['X']);
  });
  it('reads options that are numbers, and tells "only this" from "this among others"', () => {
    expect(one(['text', 'x', 'X', '', '${q} = 1'], [['select_one yn', 'q', 'Q']]).q.showIf).toMatchObject({ operator: 'is' });
    const several = [['select_multiple src', 'q', 'Q']];
    expect(one(['text', 'x', 'X', '', "${q} = 'well'"], several).notes.condition).toEqual(['X']);
    expect(one(['text', 'x', 'X', '', "selected(${q}, 'well')"], several).q.showIf).toMatchObject({ operator: 'is' });
    expect(one(['text', 'x', 'X', '', "not(selected(${q}, 'well'))"], several).notes).toEqual({ afterAnswer: ['X'] });
  });
  it('gives the condition of a section to its questions', () => {
    const { definition, notes } = read([
      source,
      ['begin_group', 'g', '', '', "${source} = 'well'"],
      ['select_one yn', 'deep', 'Deep', 'yes'],
      ['text', 'why', 'Why', 'yes', "${deep} = '1'"], // seen only by those who were asked "Deep"
      ['text', 'both', 'Both', 'yes', "${source} != 'river'"],
      ['end_group'],
      ['text', 'after', 'After', 'yes'],
    ]);
    const [first, deep, why, both, after] = definition.questions;
    expect(deep!.showIf).toMatchObject({ question: first!.key, operator: 'is' });
    expect(why).toMatchObject({ required: true, showIf: { question: deep!.key } });
    expect(both).toMatchObject({ required: false, showIf: { operator: 'is_not' } });
    expect(after).toMatchObject({ required: true, showIf: null });
    expect(notes).toEqual({ condition: ['Both'] });
  });

  it('takes over limits exactly or says so', () => {
    const limits = (type: string, constraint: string) => {
      const { q, notes } = one([type, 'x', 'X', '', '', constraint]);
      return [q.min, q.max, notes.limits?.length ?? 0];
    };
    expect(limits('integer', '(. > 0) and (. < 100)')).toEqual(['1', '99', 0]);
    expect(limits('decimal', '.>=0 and .<=1.5')).toEqual(['0', '1.5', 0]);
    expect(limits('decimal', '. > 0 and . <= 5')).toEqual(['', '5', 1]);
    expect(limits('decimal', '. < 5 or . > 10')).toEqual(['', '', 1]);
    expect(limits('date', '. <= today()')).toEqual(['', '', 1]);
    expect(limits('text', "regex(., '^[0-9]+$')")).toEqual(['', '', 1]);
  });
  it('finds the languages and names the others', () => {
    const survey = [['type', 'name', 'label::Arabic (ar)', 'label::English (en)', 'label::Kurdish (ku)', 'hint::English (en)'], ['text', 'a', 'اسم', 'Name', 'ناو', 'Full'], ['text', 'b', '', '', 'ته‌مه‌ن', '']];
    const { definition, languages, notes } = readXlsForm({ survey });
    expect(definition.questions.map(({ label }) => label)).toEqual([{ ar: 'اسم', en: 'Name' }, { ar: 'ته‌مه‌ن', en: '' }]);
    expect([languages, notes]).toEqual([['Kurdish (ku)'], { hint: ['اسم'] }]);
    const plain = readXlsForm({ survey: [['type', 'name', 'label', 'label::العربية'], ['text', 'a', 'Name', 'اسم']], settings: [['default_language'], ['English']] });
    expect(plain.definition.questions[0]!.label).toEqual({ ar: 'اسم', en: 'Name' });
  });
  it('tells what else is different', () => {
    const survey = [
      ['type', 'name', 'label', 'required', 'choice_filter', 'calculation', 'media::image', 'parameters', 'disabled'],
      ['select_one src or_other', 'a', 'A', "${b} = '1'", 'x = 1'], ['select_one none', 'b', 'About ${a}'], ['integer', 'c', '', '', '', '1 + 1', 'x.png'],
      ['range', 'd', 'D', '', '', '', '', 'start=1 end=5 step=1'], ['text', 'e', 'E', '', '', '', '', '', 'yes'], ['text', 'f', 'x'.repeat(501)],
    ];
    const { definition, notes } = readXlsForm({ survey, choices });
    expect(notes).toEqual({
      required: ['A'], other: ['A'], filter: ['A'], noOptions: ['About ${a}'], reference: ['About ${a}'], noLabel: ['c'], whole: ['c'], filled: ['c'], media: ['c'],
      disabled: ['E'], long: ['x'.repeat(501)],
    });
    expect(definition.questions[3]).toMatchObject({ min: '1', max: '5' });
    expect(definitionSchema.safeParse(definition).success).toBe(true);
  });
  it('refuses what is no form', () => {
    expect(readXlsForm({ sheet1: [['a']] }).problem).toBe('noSurvey');
    expect(readXlsForm({ survey: [['name'], ['a']] }).problem).toBe('noSurvey');
    expect(readXlsForm({ survey: [header, ['note', 'a', 'A']] })).toMatchObject({ problem: 'noQuestions', notes: { type: ['A (note)'] } });
    expect(readXlsForm({ survey: [header, ...Array.from({ length: 201 }, (_, i) => ['text', `q${i}`, 'Q'])] }).problem).toBe('tooMany');
  });
});
