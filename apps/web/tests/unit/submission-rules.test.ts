import { expect, test } from 'vitest';
import { needsNote, reviewSchema, submissionSchema } from '../../src/lib/submission-rules';

const id = '7f1d8a52-0c3e-4b52-9d0b-6a3d3c0f6a11';

test('only a first approval needs no reason', () => {
  expect(needsNote('submitted', 'approved')).toBe(false);
  for (const [status, decision] of [['submitted', 'returned'], ['submitted', 'rejected'], ['rejected', 'approved'], ['returned', 'approved']] as const)
    expect(needsNote(status, decision)).toBe(true);
});

test('a correction names the revision it replaces', () => {
  const sent = { submission: id, version: id, site: '', collected_at: '2026-12-23T08:00:00.000Z', answers: '{"q1":"7"}' };
  expect(submissionSchema.parse({ ...sent, corrects: '' })).toMatchObject({ corrects: null, site: null });
  expect(submissionSchema.parse({ ...sent, corrects: '2' }).corrects).toBe(2);
  for (const corrects of ['0', '-1', '1.5', 'x']) expect(submissionSchema.safeParse({ ...sent, corrects }).success).toBe(false);
});

test('a decision is one of three, about a known revision', () => {
  const review = { submission: id, revision: '1', status: 'submitted', decision: 'returned', note: ' why ' };
  expect(reviewSchema.parse(review)).toMatchObject({ revision: 1, note: 'why' });
  for (const wrong of [{ decision: 'submitted' }, { revision: '' }, { status: 'draft' }, { note: 'x'.repeat(2001) }])
    expect(reviewSchema.safeParse({ ...review, ...wrong }).success).toBe(false);
});
