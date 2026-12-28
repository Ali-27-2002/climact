import { z } from 'zod';

// What the website answers under /api/v1. Phones keep old versions of the app for months: fields may be added here,
// never removed or given another meaning. That would be /api/v2.
const names = { id: z.uuid(), name: z.string(), name_ar: z.string().nullable() };

/** Everything a person may see for work in the field, except the questions. GET /api/v1/projects */
export const fieldWork = z.object({
  organizations: z.array(
    z.object({
      ...names,
      timezone: z.string(),
      /** Why its projects are not listed: it is suspended, or it asks for two-step sign-in. */
      blocked: z.enum(['suspended', 'mfa']).nullable(),
    }),
  ),
  projects: z.array(
    z.object({
      ...names,
      organization_id: z.uuid(),
      code: z.string(),
      /** In use, neither archived nor hidden from this person. Without coordinates: nothing on the phone needs them yet. */
      sites: z.array(z.object({ ...names, code: z.string() })),
      /** The newest published version of each form. "id" is the form's, "version_id" the version's. */
      forms: z.array(z.object({ ...names, version_id: z.uuid(), version: z.int(), published_at: z.string() })),
    }),
  ),
});
export type FieldWork = z.infer<typeof fieldWork>;
export type FieldProject = FieldWork['projects'][number];
export type FieldForm = FieldProject['forms'][number];

/** The questions of one published version, which never change. GET /api/v1/form-versions/{id} */
export const formVersion = z.object({ id: z.uuid(), definition: z.unknown() });

/** updateApp is for the day v1 is switched off: an app that is still in use then has to know the word. */
export const apiProblems = ['signIn', 'secondStep', 'notFound', 'updateApp', 'unavailable'] as const;
export type ApiProblem = (typeof apiProblems)[number];
/** The body of every refusal, sent as application/problem+json. */
export const apiRefusal = z.object({ code: z.enum(apiProblems), title: z.string(), status: z.int(), requestId: z.string() });
