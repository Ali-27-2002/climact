import { type Answer, answerProblems, answersSchema, cleanAnswers, definitionSchema, emptyDefinition, labelIn, numberOf, problemsOf, type Question, visibleQuestions } from '@climact/forms';
import { describe, expect, it, test } from 'vitest';
import { draftSchema } from '../../src/lib/form-rules';

const q = (key: string, part: Partial<Question> = {}): Question => ({
  key, type: 'text', label: { ar: 'سؤال', en: 'Question' }, required: false, personal: false, min: '', max: '', options: [], showIf: null, ...part,
});
const options = (...keys: string[]) => keys.map((key) => ({ key, label: { ar: key, en: '' } }));
const form = (...questions: Question[]) => ({ next: 100, questions });
const source = q('q1', { type: 'single', options: options('o2', 'o3') });
const amountAt = (key: string) => q(key, { type: 'number' });
const amount = amountAt('q1');

test.each([
  ['7.5', 7.5], ['٧٫٥', 7.5], ['-3', -3], [' ۱۲ ', 12], ['0', 0],
  ['', undefined], ['7,5', undefined], ['1e5', undefined], ['abc', undefined], ['.', undefined], ['1234567890123', undefined],
])('%j is the number %s', (text, value) => expect(numberOf(text)).toBe(value));

test('a missing translation is replaced by the other language', () => {
  expect(labelIn({ ar: 'ماء', en: 'Water' }, 'ar')).toBe('ماء');
  expect(labelIn({ ar: ' ', en: 'Water' }, 'ar')).toBe('Water');
  expect(labelIn({ ar: 'ماء', en: '' }, 'en')).toBe('ماء');
});

describe('the stored shape', () => {
  it('allows an unfinished draft', () => {
    expect(definitionSchema.safeParse(emptyDefinition).success).toBe(true);
    expect(definitionSchema.safeParse(form(q('q1', { label: { ar: '', en: '' } }))).success).toBe(true);
  });
  it.each([
    ['the same key twice', form(q('q1'), q('q1'))],
    ['the same option twice', form(q('q1', { options: options('o2', 'o2') }))],
    ['an unknown type', form(q('q1', { type: 'signature' as never }))],
    ['a strange key', form(q('__proto__'))],
    ['too many questions', form(...Array.from({ length: 201 }, (_, n) => q(`q${n}`)))],
    ['no questions list', { next: 1 }],
  ])('refuses %s', (_, definition) => expect(definitionSchema.safeParse(definition).success).toBe(false));
  it('is read from the builder as JSON', () => {
    const sent = { form: crypto.randomUUID(), edits: '2', stamp: '5' };
    expect(draftSchema.parse({ ...sent, definition: JSON.stringify(form(q('q1'))) })).toMatchObject({ edits: 2, stamp: 5 });
    for (const definition of ['{', '[]', undefined]) expect(draftSchema.safeParse({ ...sent, definition }).success).toBe(false);
  });
});

describe('before publishing', () => {
  const fields = (...questions: Question[]) => problemsOf(form(...questions)).map(({ question, field }) => `${question} ${field}`);
  it('asks for a question', () => expect(fields()).toEqual(['null empty']));
  it('accepts a complete form', () =>
    expect(fields(source, q('q4', { type: 'number', min: '٠', max: '14' }), q('q5', { type: 'date', min: '2026-01-01' }), q('q6', { showIf: { question: 'q1', operator: 'is', value: 'o3' } }))).toEqual([]));
  it.each<[string, Question[]]>([
    ['q4 label', [q('q4', { label: { ar: ' ', en: '' } })]],
    ['q4 options', [q('q4', { type: 'single', options: options('o5') })]],
    ['q4 options', [q('q4', { type: 'multiple', options: [...options('o5'), { key: 'o6', label: { ar: '', en: '' } }] })]],
    ['q4 limits', [q('q4', { type: 'number', min: 'x' })]],
    ['q4 limits', [q('q4', { type: 'number', min: '10', max: '9' })]],
    ['q4 limits', [q('q4', { type: 'date', max: '2026-02-30' })]],
    ['q4 limits', [q('q4', { type: 'date', min: '2026-02-02', max: '2026-02-01' })]],
    ['q4 condition', [q('q4', { showIf: { question: 'q1', operator: 'is', value: 'o2' } }), source]], // comes later
    ['q4 condition', [q('q4', { showIf: { question: 'q9', operator: 'is', value: 'o2' } })]], // is gone
    ['q4 condition', [source, q('q4', { showIf: { question: 'q1', operator: 'is', value: 'o9' } })]],
    ['q4 condition', [source, q('q4', { showIf: { question: 'q1', operator: 'at_least', value: 'o2' } })]],
    ['q4 condition', [amount, q('q4', { showIf: { question: 'q1', operator: 'at_least', value: '' } })]],
    ['q4 condition', [q('q1'), q('q4', { showIf: { question: 'q1', operator: 'is', value: 'x' } })]],
  ])('finds: %s', (problem, questions) => expect(fields(...questions)).toEqual([problem]));
});

describe('which questions are asked', () => {
  const asked = (definition: ReturnType<typeof form>, answers: Parameters<typeof visibleQuestions>[1]) => visibleQuestions(definition, answers).map(({ key }) => key).join(' ');
  const when = (operator: 'is' | 'is_not' | 'at_least' | 'at_most', value: string) => q('q4', { showIf: { question: 'q1', operator, value } });
  it.each([
    ['is', 'o2', 'o2', true], ['is', 'o2', 'o3', false], ['is', 'o2', undefined, false], ['is', 'o2', ['o3', 'o2'], true], ['is', 'o2', [], false],
    ['is_not', 'o2', 'o3', true], ['is_not', 'o2', 'o2', false], ['is_not', 'o2', undefined, false], ['is_not', 'o2', ['o2', 'o3'], false],
  ] as const)('%s %s, answered %j: %s', (operator, value, answer, shown) =>
    expect(asked(form(source, when(operator, value)), { q1: answer as string })).toBe(shown ? 'q1 q4' : 'q1'));
  it.each([
    ['at_least', '5', '5', true], ['at_least', '5', '٤٫٩', false], ['at_least', '5', '10', true], ['at_most', '5', '5', true], ['at_most', '5', '10', false], ['at_least', '5', 'x', false],
  ] as const)('%s %s, answered %s: %s', (operator, value, answer, shown) =>
    expect(asked(form(amount, when(operator, value)), { q1: answer })).toBe(shown ? 'q1 q4' : 'q1'));
  it('an answer in a hidden question counts for nothing', () => {
    const chain = form(source, q('q4', { type: 'single', options: options('o5', 'o6'), showIf: { question: 'q1', operator: 'is', value: 'o2' } }), q('q7', { showIf: { question: 'q4', operator: 'is', value: 'o5' } }));
    expect(asked(chain, { q1: 'o2', q4: 'o5' })).toBe('q1 q4 q7');
    expect(asked(chain, { q1: 'o3', q4: 'o5' })).toBe('q1');
  });
});

const place = (latitude: string, longitude: string) => ({ latitude, longitude, accuracy: '', source: 'typed' as const });

describe('what is stored', () => {
  it('has Latin digits, no empty answers and nothing from hidden or unknown questions', () => {
    const asked = form(
      source, amountAt('q4'), q('q5'), q('q6', { type: 'location' }), q('q7'),
      q('q8', { showIf: { question: 'q1', operator: 'is', value: 'o3' } }), q('q9', { type: 'multiple', options: options('o10') }),
    );
    expect(cleanAnswers(asked, { q1: 'o2', q4: ' ٧٫١٠ ', q5: ' بئر ٣ ', q6: place('٣٣٫٣', '44.4'), q7: ' ', q8: 'hidden', q9: [], q99: 'x' })).toEqual({
      q1: 'o2', q4: '7.10', q5: 'بئر ٣', q6: place('33.3', '44.4'),
    });
  });
  it('has a known shape', () => {
    expect(answersSchema.safeParse({ q1: 'x', q2: ['o1'], q3: place('1', '2') }).success).toBe(true);
    for (const wrong of [{ __x: 'x' }, { q1: 5 }, { q1: { a: 1 } }, { q1: 'x'.repeat(2001) }, { q1: { ...place('1', '2'), source: 'x' } }])
      expect(answersSchema.safeParse(wrong).success).toBe(false);
  });
});

describe('checking answers', () => {
  it.each<[string | undefined, Partial<Question>, Answer | undefined]>([
    [undefined, {}, undefined], ['required', { required: true }, ' '], ['required', { required: true, type: 'multiple', options: options('o2') }, []],
    ['number', { type: 'number' }, 'x'], [undefined, { type: 'number', min: '0', max: '14' }, '١٤'], ['limits', { type: 'number', max: '14' }, '14.1'], ['limits', { type: 'number', min: '0' }, '-1'],
    ['date', { type: 'date' }, '2026-02-30'], ['limits', { type: 'date', max: '2026-01-31' }, '2026-02-01'], [undefined, { type: 'date', max: '2026-01-31' }, '2026-01-31'],
    ['option', { type: 'single', options: options('o2') }, 'o9'], ['option', { type: 'single', options: options('o2') }, ['o2']], [undefined, { type: 'multiple', options: options('o2') }, ['o2']],
    ['required', { type: 'photo', required: true }, []], [undefined, { type: 'photo' }, [crypto.randomUUID()]], ['photo', { type: 'photo' }, ['x']],
    ['photo', { type: 'photo' }, Array.from({ length: 6 }, () => crypto.randomUUID())], ['photo', { type: 'photo' }, 'x'],
    ['required', { type: 'location', required: true }, place(' ', '')], [undefined, { type: 'location' }, place('', '')],
    [undefined, { type: 'location' }, place('٣٣٫٣', '44.4')], ['place', { type: 'location' }, place('33.3', '')], ['place', { type: 'location' }, place('91', '44')],
    ['place', { type: 'location' }, place('33', '-181')], ['place', { type: 'location' }, '33,44'],
    ['option', { type: 'single', options: options('o2') }, place('1', '1')], ['required', {}, place('1', '1')],
  ])('%s for %j answered %j', (problem, part, answer) =>
    expect(answerProblems(form(q('q1', part)), { q1: answer })).toEqual(problem ? { q1: problem } : {}));
  it('does not ask for what is hidden', () =>
    expect(answerProblems(form(source, q('q4', { required: true, showIf: { question: 'q1', operator: 'is', value: 'o2' } })), { q1: 'o3' })).toEqual({}));
});
