// Turns an XLSForm, the workbook in which KoboToolbox and ODK keep a form, into one of ours.
// What we do not have is never dropped in silence: every such question is named in the notes.
import {
  type Definition, hasLimits, hasOptions, type Label, labelIn, mostOptions, mostQuestions, numberOf, type Question, type QuestionType,
} from '@climact/forms';

/** Questions that are not in the new form. */
export const leftOut = ['type', 'repeat', 'options', 'disabled', 'automatic'] as const;
/** Questions that are in it, but differ. */
export const changed = ['condition', 'afterAnswer', 'limits', 'required', 'whole', 'filter', 'other', 'noOptions', 'filled', 'hint', 'media', 'reference', 'noLabel', 'long', 'group'] as const;
export type Note = (typeof leftOut)[number] | (typeof changed)[number];
export type XlsForm = {
  problem?: 'noSurvey' | 'noQuestions' | 'tooMany';
  title: string;
  definition: Definition;
  notes: Partial<Record<Note, string[]>>;
  /** Languages of the file that a form here does not have. */
  languages: string[];
};

const types: Record<string, QuestionType> = {
  text: 'text', string: 'text', integer: 'number', int: 'number', decimal: 'number', range: 'number', date: 'date',
  geopoint: 'location', location: 'location', gps: 'location', image: 'photo', photo: 'photo',
};
/** What the phone writes down by itself. We keep the sender and the times anyway. */
const automatic = /^(start|end|today|deviceid|device id|username|email|phonenumber|phone number|subscriberid|simserial|sim id|audit|start-geopoint|background-audio|background-geopoint)$/;

type Row = Record<string, string>;
type Condition = NonNullable<Question['showIf']>;
type Known = { q: Question; whole: boolean; options: Map<string, string> };

export function readXlsForm(sheets: Record<string, string[][]>): XlsForm {
  const survey = rowsOf(sheets.survey);
  const choices = rowsOf(sheets.choices);
  const settings = rowsOf(sheets.settings)[0] ?? {};
  const form: XlsForm = { title: settings.form_title ?? '', definition: { next: 1, questions: [] }, notes: {}, languages: [] };
  if (!survey.length || !survey.some((row) => row.type)) return { ...form, problem: 'noSurvey' };

  const words = textsOf([...(sheets.survey?.[0] ?? []), ...(sheets.choices?.[0] ?? [])], settings.default_language);
  form.languages = words.others;
  const { questions } = form.definition;
  const known = new Map<string, Known>();
  const groups: { left?: 'repeat' | 'type'; relevant: string }[] = [];

  for (const row of survey) {
    const type = (row.type ?? '').replace(/\s+/g, ' ');
    const plainType = type.toLowerCase().replace(/_/g, ' ');
    const label = words.of(row);
    const name = labelIn(label, 'ar') || row.name || type || '…';
    const note = (kind: Note, text = name) => void (form.notes[kind] ??= []).push(text);

    const fence = plainType.match(/^(begin|end) (.+)$/);
    if (fence) {
      if (fence[1] === 'end') groups.pop();
      else {
        const left = fence[2] === 'group' ? undefined : fence[2] === 'repeat' ? 'repeat' : 'type';
        if (left) note(left, `${name} (${type})`);
        else if (labelIn(label, 'ar') && !groups.some((group) => group.left)) note('group');
        groups.push({ left, relevant: row.relevant ?? '' });
      }
      continue;
    }
    if (yes(row.disabled)) {
      note('disabled');
      continue;
    }
    if (automatic.test(plainType)) {
      note('automatic', type);
      continue;
    }
    const outside = groups.find((group) => group.left)?.left;
    if (outside) {
      note(outside);
      continue;
    }
    const choice = type.match(/^(?:select[_ ]?one|select1|select[_ ](multiple))\s+(.+?)(\s+or[_ ]other)?$/i);
    const kind = choice ? (choice[1] ? 'multiple' : 'single') : Object.hasOwn(types, plainType) ? types[plainType] : undefined;
    if (!kind || !row.type) {
      note('type', `${name} (${type || '?'})`);
      continue;
    }

    const listed = choice ? choices.filter((one) => (one.list_name ?? one['list name']) === choice[2]) : [];
    if (listed.length > mostOptions) {
      note('options');
      continue;
    }
    const key = () => form.definition.next++;
    const cut = (text: Label): Label => {
      if (Math.max(text.ar.length, text.en.length) > 500) note('long');
      return { ar: text.ar.slice(0, 500), en: text.en.slice(0, 500) };
    };
    const named = (text: Label, instead = ''): Label => (labelIn(text, 'ar') ? text : bySide(instead));
    const q: Question = {
      key: `q${key()}`, type: kind, label: cut(named(label, row.name)), required: false, personal: false, min: '', max: '', options: [], showIf: null,
    };
    if (!labelIn(label, 'ar')) note('noLabel');
    const options = new Map<string, string>();
    for (const one of listed) {
      const option = { key: `o${key()}`, label: cut(named(words.of(one), one.name)) };
      q.options.push(option);
      if (one.name && !options.has(one.name)) options.set(one.name, option.key);
    }
    if (hasOptions(kind) && q.options.length < 2) note('noOptions');
    if (choice?.[3]) note('other');
    if (row.choice_filter) note('filter');

    const whole = /^int/.test(plainType);
    if (whole) note('whole');
    if (plainType === 'range') {
      const part = (which: string, otherwise: string) => row.parameters?.match(new RegExp(`\\b${which}\\s*=\\s*(-?[\\d.]+)`, 'i'))?.[1] ?? otherwise;
      [q.min, q.max] = [part('start', '0'), part('end', '10')];
    }
    if (row.constraint && !limit(q, row.constraint, whole)) note('limits');

    q.required = yes(row.required);
    if (row.required && !q.required && !no(row.required)) note('required');
    const conditions = [...groups.map(({ relevant }) => relevant), row.relevant ?? ''].filter(Boolean);
    const { showIf, exact } = conditionFrom(conditions, known);
    q.showIf = showIf;
    if (!exact) {
      // It is asked more often than in the file, so nobody may be forced to answer it.
      q.required = false;
      note('condition');
    }
    const source = showIf && questions.find((one) => one.key === showIf.question);
    if (exact && source && showIf.operator === 'is_not' && (!source.required || source.showIf)) note('afterAnswer');

    if (row.default || row.calculation || row.trigger || yes(row.readonly ?? row.read_only)) note('filled');
    if (Object.keys(row).some((column) => /^(guidance_)?hint\b/.test(column))) note('hint');
    if (Object.keys(row).some((column) => /^(media\s*::?\s*)?(image|big-image|audio|video)\b/.test(column))) note('media');
    if (/\$\{/.test(q.label.ar + q.label.en)) note('reference');
    questions.push(q);
    if (row.name) known.set(row.name, { q, whole, options });
  }
  if (!questions.length) return { ...form, problem: 'noQuestions' };
  if (questions.length > mostQuestions) return { ...form, problem: 'tooMany' };
  return form;
}

const yes = (text = '') => /^(yes|true|true\(\)|1)$/i.test(text);
const no = (text: string) => /^(no|false|false\(\)|0)$/i.test(text);
const isArabic = (text: string) => /[\u0600-\u06ff]/.test(text);
/** A text of unknown language, on the side that its letters belong to. */
const bySide = (text: string): Label => (isArabic(text) ? { ar: text, en: '' } : { ar: '', en: text });

/** Rows by the names of their columns, without empty cells. */
function rowsOf([headers, ...rows]: string[][] = []): Row[] {
  const names = (headers ?? []).map((header) => header.trim().toLowerCase());
  return rows
    .map((row) => Object.fromEntries(row.flatMap((cell, column) => (cell.trim() && names[column] ? [[names[column], cell.trim()]] : []))))
    .filter((row) => Object.keys(row).length);
}

/** How this file writes the texts of questions and options, in which languages. */
function textsOf(headers: string[], byDefault = '') {
  const side = (language: string): 'ar' | 'en' | undefined =>
    /^ar\b|\(ar\b|arab|عرب/i.test(language) ? 'ar' : /^en\b|\(en\b|english|[إا]نج?ك?ليز/i.test(language) ? 'en' : undefined;
  const columns = [...new Set(headers.map((header) => header.trim()))].flatMap((header) => {
    const found = header.match(/^label(?:\s*::?\s*(.+))?$/i);
    return found ? [{ column: header.toLowerCase(), language: found[1] ?? '', side: side(found[1] ?? byDefault) }] : [];
  });
  const others = columns.filter((column) => column.language && !column.side);
  return {
    others: [...new Set(others.map(({ language }) => language))],
    of(row: Row): Label {
      const text: Label = { ar: '', en: '' };
      for (const { column, side } of columns) if (side) text[side] ||= row[column] ?? '';
      // Without a language, or in one we do not have: better than no text at all.
      const loose = columns.find(({ column, side }) => !side && row[column]);
      if (loose && (!loose.language || !labelIn(text, 'ar'))) {
        const guess = bySide(row[loose.column]!);
        text.ar ||= guess.ar;
        text.en ||= guess.en;
      }
      return text;
    },
  };
}

const straight = (text: string) => text.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim();
/** Without brackets around the whole. */
function bare(text: string): string {
  const inner = straight(text);
  if (!inner.startsWith('(') || !inner.endsWith(')')) return inner;
  let depth = 0;
  for (const [index, letter] of [...inner].entries()) {
    if (letter === '(') depth++;
    if (letter === ')' && !--depth && index < inner.length - 1) return inner;
  }
  return bare(inner.slice(1, -1));
}

/** Smallest and largest value from "constraint". False if part of it could not be taken over exactly. */
function limit(q: Question, constraint: string, whole: boolean) {
  if (!hasLimits(q.type)) return false;
  let exact = true;
  for (const part of bare(constraint).split(/ and /i)) {
    const found = bare(part).match(/^\. ?(>=|<=|>|<) ?(?:date\( ?)?(['"]?)([-\d.]+)\2(?: ?\))?$/i);
    const value = found && bound(q.type, found[1]!, found[3]!, whole);
    const side = found?.[1]!.startsWith('>') ? 'min' : 'max';
    if (!value || (q[side] && q[side] !== value)) exact = false;
    else q[side] = value;
  }
  return exact;
}
/** "More than 4" is "at least 5" for whole numbers, and cannot be said for others. */
function bound(type: QuestionType, operator: string, text: string, whole: boolean) {
  if (type === 'date') return operator.endsWith('=') && /^\d{4}-\d\d-\d\d$/.test(text) ? text : undefined;
  const value = numberOf(text);
  if (value === undefined || operator.endsWith('=')) return value === undefined ? undefined : text;
  return whole && Number.isInteger(value) ? String(value + (operator === '>' ? 1 : -1)) : undefined;
}

/** One condition that says the same as all of these together. Not exact if there is none; then what is left asks more often, never less. */
function conditionFrom(conditions: string[], known: Map<string, Known>): { showIf: Condition | null; exact: boolean } {
  const read = conditions.map((text) => conditionOf(text, known));
  const found = read.filter((one) => one !== undefined);
  const same = (a: Condition, b: Condition) => a.question === b.question && a.operator === b.operator && a.value === b.value;
  const questions = [...known.values()].map(({ q }) => q);
  /** Whoever sees the question that this depends on has already met the other condition. */
  const implies = (one: Condition, other: Condition): boolean => {
    const before = questions.find((q) => q.key === one.question)?.showIf;
    return !!before && (same(before, other) || implies(before, other));
  };
  const needed = found.filter((one, index) => !found.some((other, at) => (at > index && same(one, other)) || implies(other, one)));
  return { showIf: needed.at(-1) ?? null, exact: needed.length <= 1 && found.length === read.length };
}
function conditionOf(text: string, known: Map<string, Known>, not = false): Condition | undefined {
  const plain = bare(text);
  const negated = plain.match(/^not ?\((.+)\)$/i);
  if (negated) return not ? undefined : conditionOf(negated[1]!, known, true);
  const chosen = plain.match(/^selected ?\( ?\$\{ ?([^}]+?) ?\} ?, ?(['"])(.*?)\2 ?\)$/i);
  const compared = plain.match(/^\$\{ ?([^}]+?) ?\} ?(=|!=|>=|<=|>|<) ?(?:(['"])([^'"]*)\3|(-?[\d.]+))$/);
  const source = known.get((chosen ?? compared)?.[1] ?? '');
  if (!source) return undefined;
  const { q, whole, options } = source;
  const operator = chosen ? '=' : compared![2]!;
  const value = chosen ? chosen[3]! : (compared![4] ?? compared![5]!);
  if (operator === '=' || operator === '!=') {
    // "= 'a'" on several choices means that only this one was chosen, which we cannot say.
    const option = q.type === 'single' || (q.type === 'multiple' && chosen) ? options.get(value) : undefined;
    return option ? { question: q.key, operator: (operator === '=') === not ? 'is_not' : 'is', value: option } : undefined;
  }
  const edge = q.type === 'number' && !not ? bound('number', operator, value, whole) : undefined;
  return edge === undefined ? undefined : { question: q.key, operator: operator.startsWith('>') ? 'at_least' : 'at_most', value: edge };
}
