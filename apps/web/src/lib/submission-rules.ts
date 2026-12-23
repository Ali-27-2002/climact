import { answersSchema } from '@climact/forms';
import { z } from 'zod';
import { json } from './form-rules';

export type SubmissionProblem = 'denied' | 'unavailable' | 'interrupted' | 'invalid' | 'site' | 'sentBefore';
export type PhotoProblem = 'denied' | 'unavailable' | 'interrupted' | 'tooLarge' | 'unreadable';

export const submissionSchema = z.object({
  submission: z.uuid(),
  version: z.uuid(),
  site: z.union([z.literal('').transform(() => null), z.uuid()]),
  collected_at: z.iso.datetime(),
  answers: json.pipe(answersSchema),
});
export const photoSchema = z.object({ submission: z.uuid(), photo: z.uuid(), question: z.string().regex(/^q\d{1,6}$/) });
