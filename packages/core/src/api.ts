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
export const apiProblems = ['signIn', 'secondStep', 'badRequest', 'notFound', 'updateApp', 'unavailable'] as const;
export type ApiProblem = (typeof apiProblems)[number];
/** The body of every refusal, sent as application/problem+json. */
export const apiRefusal = z.object({ code: z.enum(apiProblems), title: z.string(), status: z.int(), requestId: z.string() });

// ---------------------------------------------------------------- sending

export const mostSubmissions = 20; // in one request
/** Finished answers. Sending the same again is safe. POST /api/v1/sync/submissions */
export const sendRequest = z.object({
  submissions: z
    .array(
      z.object({
        id: z.uuid(),
        version: z.uuid(),
        site: z.uuid().nullable(),
        collected_at: z.iso.datetime(),
        /** The returned revision that these answers replace. */
        corrects: z.int().positive().nullable(),
        answers: z.unknown(),
      }),
    )
    .min(1)
    .max(mostSubmissions),
});
/**
 * created, revised, duplicate: the answers are here. conflict: others were here before, and stay. forbidden, site, invalid: not
 * stored, and sending the same again will not help. unavailable: try again. One answer never decides about another.
 */
export const sendResults = ['created', 'revised', 'duplicate', 'conflict', 'forbidden', 'site', 'invalid', 'unavailable'] as const;
export type SendResult = (typeof sendResults)[number];
export const sendReply = z.object({ results: z.array(z.object({ id: z.uuid(), result: z.enum(sendResults) })) });
export type SendReply = z.infer<typeof sendReply>;

/** Asks where a photo goes, and after it was sent there, whether it has arrived. POST /api/v1/sync/photos */
export const photoRequest = z.object({ id: z.uuid(), submission: z.uuid(), question: z.string().regex(/^q\d{1,6}$/) });
/** send: put the JPEG at this address, then ask again. refused: the answers do not name it, or have been decided about. */
export const photoReply = z.discriminatedUnion('state', [
  z.object({ state: z.literal('send'), url: z.url() }),
  z.object({ state: z.literal('arrived') }),
  z.object({ state: z.literal('refused') }),
]);
export type PhotoReply = z.infer<typeof photoReply>;

/** What this person sent: the latest, and everything that was returned. GET /api/v1/submissions */
export const sentWork = z.object({
  submissions: z.array(
    z.object({
      id: z.uuid(),
      project_id: z.uuid(),
      form_id: z.uuid(),
      version_id: z.uuid(),
      name: z.string(),
      name_ar: z.string().nullable(),
      status: z.enum(['submitted', 'approved', 'returned', 'rejected']),
      revision: z.int(),
      note: z.string().nullable(),
      collected_at: z.string(),
      site: z.uuid().nullable(),
      /** Only of returned ones, which can be corrected. */
      answers: z.unknown(),
    }),
  ),
});
export type SentWork = z.infer<typeof sentWork>;
export type Sent = SentWork['submissions'][number];
