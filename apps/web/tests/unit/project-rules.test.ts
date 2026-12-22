import { expect, it, test } from 'vitest';
import { plainAmount, projectSchema } from '../../src/lib/project-rules';

const base = {
  code: ' W-1 ', name: 'Water', name_ar: '', status: 'draft', start_date: '', end_date: '', funder: ' ',
  budget_amount: '', budget_currency: 'USD', description: '',
};
const wrong = (change: object) => projectSchema.safeParse({ ...base, ...change }).error?.issues.map((i) => i.path[0]) ?? [];

test.each([
  ['25000', '25000'],
  ['25,000.50', '25000.50'],
  ['٢٥٬٠٠٠٫٥', '25000.5'],
  ['١٢٣', '123'],
])('reads the amount %s', (typed, stored) => {
  expect(plainAmount(typed)).toBe(stored);
  expect(projectSchema.parse({ ...base, budget_amount: typed })).toMatchObject({ budget_amount: stored, budget_currency: 'USD' });
});

test.each(['1,5', '1.000', '-5', '5 USD', '1,00,000', '1e5', '1234567890123'])('refuses the amount %s instead of guessing', (typed) =>
  expect(wrong({ budget_amount: typed })).toEqual(['budget_amount']),
);

it('stores empty fields as nothing, and no currency without an amount', () => {
  expect(projectSchema.parse(base)).toEqual({
    code: 'W-1', name: 'Water', name_ar: null, status: 'draft', start_date: null, end_date: null, funder: null,
    budget_amount: null, budget_currency: null, description: null,
  });
});

it('checks the dates', () => {
  expect(wrong({ start_date: '2026-05-01', end_date: '2026-05-01' })).toEqual([]);
  expect(wrong({ start_date: '2026-05-02', end_date: '2026-05-01' })).toEqual(['end_date']);
  expect(wrong({ start_date: '2026-02-30' })).toEqual(['start_date']);
});

it('knows only the listed statuses', () => expect(wrong({ status: 'deleted' })).toEqual(['status']));
