import {
  type Answer, type AnswerProblem, answerProblems, type Answers, answersSchema, cleanAnswers, type Definition, labelIn, longestAnswer, numberOf,
  type Question,
} from '@climact/forms';
import { z } from 'zod';
import { json } from './form-rules';
import { type DateOrder, momentIn, readMoment } from './local-time';
import { type ColumnNames, plain, questionHeaders } from './table-rules';

export const mostRows = 5000;
export const mostFileBytes = 5 * 1024 * 1024;
/** What one request carries; the site takes a file in several. */
export const mostAtOnce = 100;
const mostText = 300_000;

export type CellProblem = AnswerProblem | 'order' | 'moment' | 'future' | 'site' | 'hidden' | 'long' | 'extra';
export type FileProblem = 'empty' | 'noDate' | 'noQuestion' | 'twice' | 'tooMany';
export type ReadyRow = { reference: string; site: string | null; collected_at: string; answers: Answers };
type Target = { what: 'reference' | 'collectedAt' | 'siteCode' } | { what: 'question'; q: Question; part?: 'latitude' | 'longitude' | 'accuracy' };
export type ImportResult = {
  problem?: FileProblem;
  /** The header that the problem is about. */
  about?: string;
  columns: { header: string; meaning: string; sample: string }[];
  unused: string[];
  /** Questions without a column. */
  without: string[];
  rows: ReadyRow[];
  wrong: { line: number; header: string; problem: CellProblem }[];
  /** How many rows are left out because of what is in "wrong". */
  wrongRows: number;
  needsOrder: boolean;
};
type About = {
  definition: Definition; sites: { id: string; code: string }[]; names: ColumnNames[]; own: ColumnNames; locale: string;
  timeZone: string; order?: DateOrder; now: Date;
};

/** Reads a table whose first row names the columns, as our own download writes it. Nothing is guessed and nothing is left out silently. */
export function readImport(table: string[][], about: About): ImportResult {
  const { definition, sites, names, own, locale, timeZone, order, now } = about;
  const result: ImportResult = { columns: [], unused: [], without: [], rows: [], wrong: [], wrongRows: 0, needsOrder: false };
  const start = table.findIndex((row) => row.some(Boolean));
  const body = table.slice(start + 1);
  const filled = body.filter((row) => row.some(Boolean));
  if (start < 0 || !filled.length) return { ...result, problem: 'empty' };
  if (filled.length > mostRows) return { ...result, problem: 'tooMany' };

  const headers = table[start]!;
  const known = targets(definition, names);
  const targetOf = headers.map((header) => known.get(plain(header)));
  const meaning = (target: Target) =>
    target.what === 'question' ? labelIn(target.q.label, locale) + (target.part ? ` · ${own[target.part]}` : '') : own[target.what];
  const seen = new Set<string>();
  for (const [index, target] of targetOf.entries()) {
    if (!target) {
      if (headers[index]) result.unused.push(headers[index]);
      continue;
    }
    const name = target.what === 'question' ? target.q.key + (target.part ?? '') : target.what;
    if (seen.has(name)) return { ...result, problem: 'twice', about: headers[index] };
    seen.add(name);
    result.columns.push({ header: headers[index]!, meaning: meaning(target), sample: filled.find((row) => row[index])?.[index] ?? '' });
  }
  result.without = definition.questions
    .filter(({ key }) => !targetOf.some((target) => target?.what === 'question' && target.q.key === key))
    .map(({ label }) => labelIn(label, locale));
  if (!seen.has('collectedAt')) return { ...result, problem: 'noDate' };
  if (!targetOf.some((target) => target?.what === 'question')) return { ...result, problem: 'noQuestion' };

  const siteByCode = new Map(sites.map(({ id, code }) => [plain(code), id]));
  for (const [index, row] of body.entries()) {
    if (!row.some(Boolean)) continue;
    const line = start + index + 2;
    const problems = new Map<string, CellProblem>();
    const ready: ReadyRow = { reference: '', site: null, collected_at: '', answers: {} };
    const headerOf = new Map<string, string>();
    const unread = new Set<string>();
    if (row.some((cell, column) => cell && !headers[column])) problems.set('…', 'extra');
    for (const [column, target] of targetOf.entries()) {
      if (!target) continue;
      const [header, text] = [headers[column]!, row[column] ?? ''];
      if (target.what === 'question') {
        headerOf.set(target.q.key, header);
        const read = readAnswer(target.q, target.part, text, ready.answers[target.q.key], order);
        if ('problem' in read) {
          problems.set(header, read.problem);
          unread.add(target.q.key);
        } else ready.answers[target.q.key] = read.answer;
      } else if (target.what === 'reference') ready.reference = z.uuid().safeParse(text).success ? text.toLowerCase() : '';
      else if (target.what === 'siteCode') {
        ready.site = siteByCode.get(plain(text)) ?? null;
        if (text && !ready.site) problems.set(header, 'site');
      } else {
        const moment = readMoment(text, order);
        if (!moment || moment === 'order') problems.set(header, moment ?? 'moment');
        else {
          ready.collected_at = momentIn(timeZone, moment);
          if (new Date(ready.collected_at) > now) problems.set(header, 'future');
        }
      }
    }
    // Everything wrong with a row is told at once, except what may only follow from an answer that could not be read.
    const given = Object.keys(ready.answers).filter((key) => ready.answers[key] !== undefined);
    const clean = cleanAnswers(definition, ready.answers);
    for (const key of given) if (!unread.size && !(key in clean)) problems.set(headerOf.get(key)!, 'hidden');
    for (const [key, problem] of Object.entries(importProblems(definition, clean)))
      if (!unread.has(key))
        problems.set(headerOf.get(key) ?? labelIn(definition.questions.find((q) => q.key === key)!.label, locale), problem);
    ready.answers = clean;
    if (problems.size) {
      result.wrongRows++;
      for (const [header, problem] of problems) result.wrong.push({ line, header, problem });
    } else result.rows.push(ready);
  }
  result.needsOrder = result.wrong.some(({ problem }) => problem === 'order');
  return result;
}

/** As in the form, but a file cannot bring photos, so a missing one does not keep a row out. */
export const importProblems = (definition: Definition, answers: Answers) => {
  const photos = definition.questions.filter(({ type }) => type === 'photo').map(({ key }) => key);
  return Object.fromEntries(
    Object.entries(answerProblems(definition, answers)).filter(([key, problem]) => !(photos.includes(key) && problem === 'required')),
  );
};

/** What each header means, in either language, by text or by key. A text that two questions share means neither. */
function targets(definition: Definition, names: ColumnNames[]) {
  const found = new Map<string, Target>();
  const unclear = new Set<string>();
  const add = (text: string, target: Target) => {
    const name = plain(text);
    const before = found.get(name);
    if (before && !(before.what === 'question' && target.what === 'question' && before.q === target.q)) unclear.add(name);
    else found.set(name, target);
  };
  const questions = definition.questions.filter(({ type }) => type !== 'photo');
  const texts = ['ar', 'en'].map((locale) => questionHeaders(definition.questions, locale, names));
  for (const q of questions)
    for (const text of [`[${q.key}]`, ...texts.map((headers) => headers.get(q.key)!)]) {
      if (q.type !== 'location') add(text, { what: 'question', q });
      else for (const part of ['latitude', 'longitude', 'accuracy'] as const) for (const one of names) add(`${text} · ${one[part]}`, { what: 'question', q, part });
    }
  for (const name of unclear) found.delete(name);
  for (const what of ['reference', 'collectedAt', 'siteCode'] as const) for (const one of names) found.set(plain(one[what]), { what });
  return found;
}

function readAnswer(
  q: Question, part: 'latitude' | 'longitude' | 'accuracy' | undefined, text: string, before: Answer | undefined, order?: DateOrder,
): { answer: Answer | undefined } | { problem: CellProblem } {
  if (part) {
    const place = typeof before === 'object' && !Array.isArray(before) ? before : { latitude: '', longitude: '', accuracy: '', source: 'typed' as const };
    if (!text) return { answer: before };
    if (numberOf(text) === undefined || (part === 'accuracy' && numberOf(text)! < 0)) return { problem: 'place' };
    // Only a device tells how exact a place is.
    return { answer: { ...place, [part]: part === 'accuracy' ? String(numberOf(text)) : text, ...(part === 'accuracy' ? { source: 'device' as const } : {}) } };
  }
  if (!text) return { answer: undefined };
  if (text.length > longestAnswer) return { problem: 'long' };
  if (q.type === 'date') {
    const moment = readMoment(text, order);
    if (moment === 'order') return { problem: 'order' };
    return moment && !moment.time ? { answer: moment.date } : { problem: 'date' };
  }
  if (q.type !== 'single' && q.type !== 'multiple') return { answer: text };
  const keys = (q.type === 'multiple' && optionOf(q, text) === undefined ? text.split('|') : [text]).map((one) => optionOf(q, one));
  if (keys.some((key) => key === undefined)) return { problem: 'option' };
  return { answer: q.type === 'single' ? keys[0]! : [...new Set(keys as string[])] };
}
/** The option with this key or text. None if two are written alike. */
function optionOf({ options }: Question, text: string) {
  const wanted = plain(text);
  const found = options.filter(({ key, label }) => key === wanted || plain(label.ar) === wanted || plain(label.en) === wanted);
  return wanted && found.length === 1 ? found[0]!.key : undefined;
}

export type ImportRow = Omit<ReadyRow, 'reference'> & { id: string; reference: string };

/** Gives every row an id made from its content, so that the same file sent twice, by anyone, is stored once. */
export async function withIds(form: string, rows: ReadyRow[]): Promise<ImportRow[]> {
  const times = new Map<string, number>();
  return Promise.all(
    rows.map((row) => {
      const answers = Object.entries(row.answers).sort(([a], [b]) => (a < b ? -1 : 1));
      const content = JSON.stringify([form, row.site, row.collected_at, answers]);
      const time = (times.get(content) ?? 0) + 1; // equal rows in one file are separate answers
      times.set(content, time);
      return crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${time} ${content}`)).then((digest) => {
        const bytes = new Uint8Array(digest).slice(0, 16);
        bytes[6] = (bytes[6]! & 0x0f) | 0x80; // version 8: made by the application
        bytes[8] = (bytes[8]! & 0x3f) | 0x80;
        const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
        return { ...row, id: hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5') };
      });
    }),
  );
}
/** Parts small enough for one request each. */
export function inParts<T>(rows: T[]): T[][] {
  const parts: T[][] = [];
  let size = 0;
  for (const row of rows) {
    const length = JSON.stringify(row).length;
    if (!parts.length || parts.at(-1)!.length >= mostAtOnce || size + length > mostText) {
      parts.push([]);
      size = 0;
    }
    parts.at(-1)!.push(row);
    size += length;
  }
  return parts;
}

export type ImportProblem = 'denied' | 'unavailable' | 'interrupted' | 'invalid' | 'site';
export const importSchema = z.object({
  version: z.uuid(),
  file: z.string().trim().min(1).max(255),
  rows: json.pipe(
    z
      .array(
        z.object({
          id: z.uuid(),
          reference: z.union([z.literal(''), z.uuid()]),
          site: z.uuid().nullable(),
          collected_at: z.iso.datetime(),
          answers: answersSchema,
        }),
      )
      .min(1)
      .max(mostAtOnce),
  ),
});
