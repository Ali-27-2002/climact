import { answersSchema } from '@climact/forms';
import { z } from 'zod';
import { json } from './form-rules';

export type SubmissionProblem = 'denied' | 'unavailable' | 'interrupted' | 'invalid' | 'site' | 'sentBefore' | 'closed';
export type PhotoProblem = 'denied' | 'unavailable' | 'interrupted' | 'tooLarge' | 'unreadable';

export const statuses = ['submitted', 'approved', 'returned', 'rejected'] as const;
export type SubmissionStatus = (typeof statuses)[number];
export type ReviewState = { saved?: boolean; problem?: 'denied' | 'unavailable' | 'changed' | 'note'; note?: string };

export const submissionSchema = z.object({
  submission: z.uuid(),
  version: z.uuid(),
  site: z.union([z.literal('').transform(() => null), z.uuid()]),
  collected_at: z.iso.datetime(),
  /** The returned revision that these answers replace; empty when they are sent for the first time. */
  corrects: z.union([z.literal('').transform(() => null), z.coerce.number().int().positive()]),
  answers: json.pipe(answersSchema),
});
export const reviewSchema = z.object({
  submission: z.uuid(),
  revision: z.coerce.number().int().positive(),
  status: z.enum(statuses),
  decision: z.enum(['approved', 'returned', 'rejected']),
  note: z.string().trim().max(2000),
});
/** Everything but a first approval needs a reason. */
export const needsNote = (status: SubmissionStatus, decision: SubmissionStatus) => status !== 'submitted' || decision !== 'approved';
export const photoSchema = z.object({ submission: z.uuid(), photo: z.uuid(), question: z.string().regex(/^q\d{1,6}$/) });
