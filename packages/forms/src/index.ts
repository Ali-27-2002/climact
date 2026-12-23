// What a form is, what is wrong with it, and what is wrong with its answers.
// The same code runs in the builder, on the server and later on the phone, so none of them can disagree.
import { z } from 'zod';

export const questionTypes = ['text', 'number', 'single', 'multiple', 'date', 'location', 'photo'] as const;
export type QuestionType = (typeof questionTypes)[number];
export const operators = ['is', 'is_not', 'at_least', 'at_most'] as const;
export type Operator = (typeof operators)[number];
export const mostQuestions = 200;
export const mostOptions = 100;

// Keys are given once and never again in the same form, so an answer keeps its meaning across versions.
const label = z.object({ ar: z.string().max(500), en: z.string().max(500) });
const limit = z.string().max(40);
const question = z.object({
  key: z.string().regex(/^q\d{1,6}$/),
  type: z.enum(questionTypes),
  label,
  required: z.boolean(),
  /** Tells something about a person: left out of exports unless someone asks for it. */
  personal: z.boolean(),
  /** Limits of numbers and dates, as typed. Empty means none. */
  min: limit,
  max: limit,
  options: z.array(z.object({ key: z.string().regex(/^o\d{1,6}$/), label })).max(mostOptions),
  /** Asked only if an earlier question was answered like this. */
  showIf: z.object({ question: z.string().max(10), operator: z.enum(operators), value: limit }).nullable(),
});
const unique = (keys: string[]) => new Set(keys).size === keys.length;

/** The shape of a stored form. A draft may still be incomplete: see problemsOf. */
export const definitionSchema = z
  .object({ next: z.int().min(1).max(999_999), questions: z.array(question).max(mostQuestions) })
  .refine(({ questions }) => unique(questions.flatMap(({ key, options }) => [key, ...options.map((option) => option.key)])));

export type Definition = z.infer<typeof definitionSchema>;
export type Question = Definition['questions'][number];
export type Label = Question['label'];

export const emptyDefinition: Definition = { next: 1, questions: [] };

/** A text in the reader's language, or in the other one if it was not translated. */
export const labelIn = (text: Label, locale: string) =>
  (locale === 'ar' ? text.ar.trim() || text.en.trim() : text.en.trim() || text.ar.trim());

export const hasLimits = (type: QuestionType) => type === 'number' || type === 'date';
export const hasOptions = (type: QuestionType) => type === 'single' || type === 'multiple';
/** How a question's answer can decide about a later one. Empty if it cannot. */
export const operatorsFor = (type: QuestionType): Operator[] =>
  hasOptions(type) ? ['is', 'is_not'] : type === 'number' ? ['at_least', 'at_most'] : [];

/** A number as people type it, in Arabic or Latin digits. Undefined if it is none. */
export function numberOf(text: string) {
  const plain = latin(text);
  return /^[-+]?\d{1,12}(\.\d{1,9})?$/.test(plain) ? Number(plain) : undefined;
}
const latin = (text: string) =>
  text
    .trim()
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x6f0))
    .replace(/٫/g, '.');
const isDate = (text: string) => z.iso.date().safeParse(text).success;

export type FormProblem = { question: string | null; field: 'empty' | 'label' | 'options' | 'limits' | 'condition' };

/** What must be put right before the form can be published. */
export function problemsOf({ questions }: Definition): FormProblem[] {
  if (!questions.length) return [{ question: null, field: 'empty' }];
  return questions.flatMap((q, index) => {
    const found: FormProblem['field'][] = [];
    if (!labelIn(q.label, 'ar')) found.push('label');
    if (hasOptions(q.type) && (q.options.length < 2 || q.options.some((option) => !labelIn(option.label, 'ar')))) found.push('options');
    if (hasLimits(q.type) && !limitsMakeSense(q)) found.push('limits');
    if (q.showIf && !conditionMakesSense(q.showIf, questions.slice(0, index))) found.push('condition');
    return found.map((field) => ({ question: q.key, field }));
  });
}
function limitsMakeSense({ type, min, max }: Question) {
  const read = (text: string) => (type === 'number' ? numberOf(text) : isDate(text) ? text : undefined);
  if ((min && read(min) === undefined) || (max && read(max) === undefined)) return false;
  return !min || !max || read(min)! <= read(max)!;
}
function conditionMakesSense({ question: key, operator, value }: NonNullable<Question['showIf']>, earlier: Question[]) {
  const source = earlier.find((q) => q.key === key);
  if (!source || !operatorsFor(source.type).includes(operator)) return false;
  return source.type === 'number' ? numberOf(value) !== undefined : source.options.some((option) => option.key === value);
}

export const longestAnswer = 2000;
export const mostPhotos = 5;
const placeSchema = z.object({
  /** Degrees, as typed or as measured. */
  latitude: z.string().max(40),
  longitude: z.string().max(40),
  /** Metres. Known only if the device measured the place; empty otherwise. */
  accuracy: z.string().max(20),
  source: z.enum(['device', 'typed']),
});
export type Place = z.infer<typeof placeSchema>;

/** Text, number and date as typed; the key of the chosen option, or several; a place; the ids of photos. */
export type Answer = string | string[] | Place;
export type Answers = Record<string, Answer | undefined>;

/** The shape of stored answers. Whether they fit the questions is for answerProblems to say. */
export const answersSchema = z.record(
  z.string().regex(/^q\d{1,6}$/),
  z.union([z.string().max(longestAnswer), z.array(z.string().max(40)).max(mostOptions), placeSchema]),
);
export const isPlace = (answer: Answer | undefined): answer is Place => typeof answer === 'object' && !Array.isArray(answer);

const isEmpty = (answer: Answer | undefined) =>
  answer === undefined ||
  (isPlace(answer) ? !answer.latitude.trim() && !answer.longitude.trim() : Array.isArray(answer) ? !answer.length : !answer.trim());

/** What is stored: only answers to visible questions, without empty ones, and figures in Latin digits. */
export function cleanAnswers(definition: Definition, answers: Answers): Record<string, Answer> {
  const clean: Record<string, Answer> = {};
  for (const { key, type } of visibleQuestions(definition, answers)) {
    const answer = answers[key];
    if (answer === undefined || isEmpty(answer)) continue;
    clean[key] = isPlace(answer)
      ? { ...answer, latitude: latin(answer.latitude), longitude: latin(answer.longitude) }
      : typeof answer === 'string'
        ? type === 'number' ? latin(answer) : answer.trim()
        : answer;
  }
  return clean;
}

/** The questions that these answers lead to. What was answered in a hidden question does not count. */
export function visibleQuestions({ questions }: Definition, answers: Answers): Question[] {
  const visible = new Map<string, Question>();
  for (const q of questions) if (!q.showIf || holds(q.showIf, visible.get(q.showIf.question), answers)) visible.set(q.key, q);
  return [...visible.values()];
}
function holds({ operator, value }: NonNullable<Question['showIf']>, source: Question | undefined, answers: Answers) {
  const answer = source && answers[source.key];
  if (answer === undefined || isPlace(answer) || !answer.length) return false;
  if (operator === 'is') return [answer].flat().includes(value);
  if (operator === 'is_not') return ![answer].flat().includes(value);
  const [given, bound] = [numberOf(String(answer)), numberOf(value)];
  if (given === undefined || bound === undefined) return false;
  return operator === 'at_least' ? given >= bound : given <= bound;
}

export type AnswerProblem = 'required' | 'number' | 'date' | 'option' | 'limits' | 'place' | 'photo';

/** What is wrong with the answers, by question. Only visible questions are looked at. */
export function answerProblems(definition: Definition, answers: Answers): Record<string, AnswerProblem> {
  const problems: Record<string, AnswerProblem> = {};
  for (const q of visibleQuestions(definition, answers)) {
    const problem = problemWith(q, answers[q.key]);
    if (problem) problems[q.key] = problem;
  }
  return problems;
}
const inDegrees = (text: string, limit: number) => Math.abs(numberOf(text) ?? Infinity) <= limit;
function problemWith(q: Question, answer: Answer | undefined): AnswerProblem | undefined {
  if (answer === undefined || isEmpty(answer)) return q.required ? 'required' : undefined;
  if (q.type === 'location') return isPlace(answer) && inDegrees(answer.latitude, 90) && inDegrees(answer.longitude, 180) ? undefined : 'place';
  if (q.type === 'photo')
    return Array.isArray(answer) && answer.length <= mostPhotos && answer.every((id) => z.uuid().safeParse(id).success) ? undefined : 'photo';
  if (isPlace(answer)) return hasOptions(q.type) ? 'option' : 'required';
  if (hasOptions(q.type)) {
    const known = [answer].flat().every((key) => q.options.some((option) => option.key === key));
    return known && Array.isArray(answer) === (q.type === 'multiple') ? undefined : 'option';
  }
  const text = String(answer).trim();
  if (q.type === 'number') {
    const value = numberOf(text);
    if (value === undefined) return 'number';
    return (q.min && value < numberOf(q.min)!) || (q.max && value > numberOf(q.max)!) ? 'limits' : undefined;
  }
  if (q.type === 'date') {
    if (!isDate(text)) return 'date';
    return (q.min && text < q.min) || (q.max && text > q.max) ? 'limits' : undefined;
  }
}
