import { type Answer, answerProblems, type Answers, type Definition, isPlace, labelIn, type Question } from '@climact/forms';
import { asText } from './csv';
import { writeMoment } from './local-time';
import type { Shape } from './site-rules';

export const columnKeys = [
  'reference', 'status', 'collectedAt', 'receivedAt', 'siteCode', 'siteName', 'sender', 'version', 'file', 'doubtful', 'link', 'placeFrom',
  'latitude', 'longitude', 'accuracy', 'photos',
] as const;
export type ColumnNames = Record<(typeof columnKeys)[number], string>;

/** How texts are compared: without regard to case, spacing and invisible marks. */
export const plain = (text: string) =>
  text.normalize('NFC').replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();

/** The questions of all versions, newest first, each once. One that was ever marked personal counts as personal. */
export function allQuestions(newestFirst: Definition[]): Question[] {
  const found = new Map<string, Question>();
  for (const { questions } of newestFirst)
    for (const q of questions) {
      const known = found.get(q.key);
      if (!known) found.set(q.key, q);
      else {
        const options = [...known.options, ...q.options.filter(({ key }) => !known.options.some((option) => option.key === key))];
        found.set(q.key, { ...known, options, personal: known.personal || q.personal });
      }
    }
  return [...found.values()];
}

/** What stands above a question's column: its text, with its key if the text alone could mean another column too. */
export function questionHeaders(questions: Question[], locale: string, names: ColumnNames[]): Map<string, string> {
  const taken = names.flatMap((one) => Object.values(one).map(plain));
  const texts = ({ label }: Question) => [label.ar, label.en].map(plain).filter(Boolean);
  return new Map(
    questions.map((q) => {
      const own = texts(q);
      const shared = own.some((text) => taken.includes(text) || questions.some((other) => other !== q && texts(other).includes(text)));
      const text = labelIn(q.label, locale).replace(/\s+/g, ' ');
      return [q.key, shared || !text ? `${text} [${q.key}]`.trim() : text];
    }),
  );
}

export type ExportSite = { code: string; name: string; restricted: boolean; geom?: Shape };
export type ExportRow = {
  id: string; status: string; collected_at: string; received_at: string; site?: ExportSite; sender?: string; version: number; file: string | null;
  link: string; answers: Answers; definition: Definition;
};
type Cell = string | number;
type Options = {
  questions: Question[]; locale: string; names: ColumnNames[]; own: ColumnNames; timeZone: string;
  /** Adds what can tell about people or endanger them: personal answers, senders, and places at restricted sites. */
  personal: boolean;
};

/** One row per submission. Numbers stay numbers; everything else is text. */
export function tableOf(rows: ExportRow[], { questions, locale, names, own, timeZone, personal }: Options) {
  const shown = questions.filter((q) => personal || !q.personal);
  const headers = questionHeaders(questions, locale, names);
  const columns: { header: string; read: (row: ExportRow) => Cell }[] = [
    { header: own.reference, read: (row) => row.id },
    { header: own.status, read: (row) => row.status },
    { header: own.collectedAt, read: (row) => writeMoment(row.collected_at, timeZone) },
    { header: own.receivedAt, read: (row) => writeMoment(row.received_at, timeZone) },
    { header: own.siteCode, read: ({ site }) => site?.code ?? '' },
    { header: own.siteName, read: ({ site }) => site?.name ?? '' },
    ...(personal ? [{ header: own.sender, read: ({ sender }: ExportRow) => sender ?? '' }] : []),
    { header: own.version, read: (row) => row.version },
    { header: own.file, read: (row) => row.file ?? '' },
    ...shown.flatMap((q) => {
      const header = headers.get(q.key)!;
      if (q.type !== 'location') return [{ header: q.type === 'photo' ? `${header} · ${own.photos}` : header, read: ({ answers }: ExportRow) => cellOf(q, answers[q.key], locale) }];
      return (['latitude', 'longitude', 'accuracy'] as const).map((part) => ({
        header: `${header} · ${own[part]}`,
        read: (row: ExportRow) => {
          const place = placeOf(row, q.key, personal);
          return place?.[part] ? Number(place[part]) : '';
        },
      }));
    }),
    {
      header: own.doubtful,
      read: ({ definition, answers }) =>
        Object.keys(answerProblems(definition, answers)).filter((key) => shown.some((q) => q.key === key)).map((key) => headers.get(key)).join(' | '),
    },
    { header: own.link, read: (row) => row.link },
  ];
  return { headers: columns.map(({ header }) => header), rows: rows.map((row) => columns.map(({ read }) => read(row))) };
}
/** The place that was answered, unless it would give a restricted site away. */
function placeOf({ answers, site }: ExportRow, key: string, personal: boolean) {
  const answer = answers[key];
  return isPlace(answer) && (personal || !site?.restricted) ? answer : undefined;
}
function cellOf(q: Question, answer: Answer | undefined, locale: string): Cell {
  if (answer === undefined || isPlace(answer)) return '';
  if (q.type === 'photo') return answer.length;
  if (q.type === 'number' && !Number.isNaN(Number(answer))) return Number(answer);
  return [answer]
    .flat()
    .map((value) => {
      const option = q.options.find(({ key }) => key === value);
      return option ? labelIn(option.label, locale) : value;
    })
    .join(' | ');
}

export const csvRows = (rows: Cell[][]) => rows.map((row) => row.map((cell) => (typeof cell === 'number' ? String(cell) : asText(cell))));

/** Places come from the first place question that was answered, otherwise from the site; the column "placeFrom" tells which. */
export function geoJsonOf(rows: ExportRow[], options: Options) {
  const { questions, own, personal } = options;
  const { headers, rows: cells } = tableOf(rows, options);
  const labels = questionHeaders(questions, options.locale, options.names);
  const asked = questions.filter((q) => q.type === 'location' && (personal || !q.personal));
  return {
    type: 'FeatureCollection',
    features: rows.map((row, index) => {
      const from = asked.find((q) => placeOf(row, q.key, personal));
      const place = from && placeOf(row, from.key, personal);
      const site = row.site && (personal || !row.site.restricted) ? row.site.geom : undefined;
      return {
        type: 'Feature',
        id: row.id,
        geometry: place ? { type: 'Point', coordinates: [Number(place.longitude), Number(place.latitude)] } : (site ?? null),
        properties: {
          ...Object.fromEntries(headers.map((header, column) => [header, cells[index]![column] === '' ? null : cells[index]![column]!])),
          [own.placeFrom]: from ? labels.get(from.key)! : site ? own.siteName : null,
        },
      };
    }),
  };
}
