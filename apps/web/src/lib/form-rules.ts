import { z } from 'zod';
import { definitionSchema } from '@climact/forms';
import { emptyAsNull } from './organization-rules';

const name = z.string().trim().min(2).max(300);
export const formNames = z.object({ name, name_ar: emptyAsNull(name) });
export type FormNameField = keyof z.infer<typeof formNames>;
export const formNameFields: FormNameField[] = ['name', 'name_ar'];

export type NewFormState = {
  problem?: 'denied' | 'unavailable';
  fields?: FormNameField[];
  values?: Partial<Record<FormNameField, string>>;
};
export type FormDraftState = {
  /** The draft's counter in the database; 0 while there is no draft. */
  edits: number;
  /** Which state of the builder was last saved. */
  saved?: number;
  problem?: 'denied' | 'unavailable' | 'changed' | 'unchanged' | 'incomplete' | 'size';
  fields?: FormNameField[];
};

export type ImportedForm = {
  problem?: 'denied' | 'unavailable' | 'size';
  fields?: FormNameField[];
  /** The new form. With a problem it is still without its questions, and the next attempt goes on with it. */
  form?: string;
};
/** What the database takes; see the migration of the forms. */
export const mostFormBytes = 500_000;

/** A form field that holds JSON. */
export const json = z.string().transform((text, context) => {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    context.addIssue('not JSON');
    return z.NEVER;
  }
});
export const importedSchema = z.object({ form: z.uuid().optional(), definition: json.pipe(definitionSchema) });
export const draftSchema = z.object({
  form: z.uuid(),
  edits: z.coerce.number().int().min(0),
  stamp: z.coerce.number().int(),
  definition: json.pipe(definitionSchema),
});
