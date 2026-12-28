import { latinDigits } from './project-rules';

type Parts = [year: number, month: number, day: number, hour: number, minute: number, second: number];

function partsIn(timeZone: string, time: Date): Parts {
  const found = Object.fromEntries(
    new Intl.DateTimeFormat('en-US-u-ca-gregory-nu-latn', {
      timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
    }).formatToParts(time).map(({ type, value }) => [type, Number(value)]),
  );
  return [found.year!, found.month!, found.day!, found.hour!, found.minute!, found.second!];
}
const utc = ([year, month, ...rest]: Parts) => Date.UTC(year, month - 1, ...rest);
const two = (n: number) => String(n).padStart(2, '0');

/** Year first, so that spreadsheets sort it and nobody takes the month for the day. */
export function writeMoment(time: string, timeZone: string) {
  const [year, month, day, hour, minute] = partsIn(timeZone, new Date(time));
  return `${year}-${two(month)}-${two(day)} ${two(hour)}:${two(minute)}`;
}

/** Whether 5/6/2025 is the 5th of June or the 6th of May. Nobody can tell from the file. */
export type DateOrder = 'day' | 'month';
export type Moment = { date: string; time?: string } | 'order' | undefined;

const clock = String.raw`(?:[T ,]+(\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?\s*(AM|PM|ص|م)?)?`;
const yearFirst = new RegExp(String.raw`^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})${clock}$`, 'i');
const yearLast = new RegExp(String.raw`^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})${clock}$`, 'i');

/** A date as people and spreadsheets write it, perhaps with the time. "order" if it can be read in two ways. */
export function readMoment(text: string, order?: DateOrder): Moment {
  const plain = latinDigits(text);
  let found = plain.match(yearFirst);
  let [year, month, day] = [found?.[1], found?.[2], found?.[3]];
  if (!found) {
    found = plain.match(yearLast);
    if (!found) return undefined;
    if (!order) return 'order';
    [day, month] = order === 'day' ? [found[1], found[2]] : [found[2], found[1]];
    year = found[3];
  }
  const date = `${year}-${two(Number(month))}-${two(Number(day))}`;
  const real = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(real.getTime()) || real.toISOString().slice(0, 10) !== date) return undefined;
  if (!found[4]) return { date };
  let hour = Number(found[4]);
  const half = found[7]?.toLowerCase();
  if (half) {
    if (hour < 1 || hour > 12) return undefined;
    hour = (hour % 12) + (half === 'pm' || half === 'م' ? 12 : 0);
  }
  if (hour > 23 || Number(found[5]) > 59 || Number(found[6] ?? 0) > 59) return undefined;
  return { date, time: `${two(hour)}:${found[5]}:${found[6] ?? '00'}` };
}

/** The moment at which clocks in this zone show this. Without a time, the beginning of the day. */
export function momentIn(timeZone: string, { date, time = '00:00:00' }: { date: string; time?: string }) {
  const wanted = Date.parse(`${date}T${time}Z`);
  let at = wanted;
  // Twice, for days on which the clocks change.
  for (let i = 0; i < 2; i++) at = wanted - (utc(partsIn(timeZone, new Date(at))) - at);
  return new Date(at).toISOString();
}
