import { useFormatter, useTranslations } from 'next-intl';
import { axisSteps, type ClimateRecord, type Month } from '@/lib/climate-rules';

const width = 720;
const height = 260;
const box = { start: 44, top: 14, end: width - 8, bottom: height - 30 };

/** Months run from left to right in both languages. A month without a value stays empty. */
export function ClimateChart({ kind, months }: { kind: 'rain' | 'temperature'; months: Month[] }) {
  const t = useTranslations('climate');
  const format = useFormatter();
  const number = (value: number) => format.number(value, { maximumFractionDigits: 1 });
  const name = (month: string) => format.dateTime(new Date(month), { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const of = (month: Month) => (kind === 'rain' ? [month.rainfall, month.rainfall_normal] : [month.temperature_min, month.temperature_mean, month.temperature_max]);
  const values = months.flatMap(of).flatMap((one) => (typeof one?.value === 'number' ? [one.value] : []));
  if (!values.length) return <p className="mt-4 text-muted">{t('noneOfKind')}</p>;
  const steps = axisSteps(values, kind === 'rain');
  const [low, high] = [steps[0]!, steps.at(-1)!];
  const y = (value: number) => box.bottom - ((value - low) / (high - low)) * (box.bottom - box.top);
  const slot = (box.end - box.start) / months.length;
  const x = (n: number) => box.start + (n + 0.5) * slot;
  const bar = Math.min(24, Math.max(1.5, slot - 2));
  const years = months.flatMap(({ month }, n) => (month.endsWith('-01-01') ? [{ year: month.slice(0, 4), n }] : []));
  // Lines and bands stop where a value is missing and begin again after it.
  const pieces = months.reduce<number[][]>((found, month, n) => {
    if (kind === 'temperature' && of(month).every((one) => typeof one?.value === 'number')) {
      const last = found.at(-1);
      if (last?.at(-1) === n - 1) last.push(n);
      else found.push([n]);
    }
    return found;
  }, []);
  const at = (n: number, one: 'temperature_min' | 'temperature_mean' | 'temperature_max') => `${x(n).toFixed(1)},${y(months[n]![one]!.value!).toFixed(1)}`;
  const describe = (one: ClimateRecord | undefined, label: string) => `${label}: ${typeof one?.value === 'number' ? `${number(one.value)} ${one.unit}` : t('gap')}`;
  return (
    <figure className="mt-5 card">
      <div dir="ltr" className="overflow-x-auto" tabIndex={0} role="group" aria-label={t(`${kind}.chart`)}>
        <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={t(`${kind}.chart`)} className="w-full min-w-xl">
          {steps.map((step) => (
            <g key={step}>
              <line x1={box.start} x2={box.end} y1={y(step)} y2={y(step)} className="stroke-line" strokeWidth={1} />
              <text x={box.start - 8} y={y(step) + 4} textAnchor="end" className="fill-muted text-xs">{number(step)}</text>
            </g>
          ))}
          {years.map(({ year, n }) => (
            <text key={year} x={x(n)} y={height - 8} textAnchor="middle" className="fill-muted text-xs">{year}</text>
          ))}
          {kind === 'rain'
            ? months.map(({ month, rainfall, rainfall_normal }, n) => (
                <g key={month}>
                  {typeof rainfall?.value === 'number' && rainfall.value > 0 && (
                    <path d={barPath(x(n) - bar / 2, y(rainfall.value), bar, box.bottom)} className="fill-rain" />
                  )}
                  {/* With a rim, so that the line also shows on top of a bar. */}
                  {typeof rainfall_normal?.value === 'number' &&
                    [['stroke-surface', 5], ['stroke-ink', 2]].map(([colour, thickness]) => (
                      <line key={colour} x1={x(n) - slot / 2 + 0.5} x2={x(n) + slot / 2 - 0.5} y1={y(rainfall_normal.value!)} y2={y(rainfall_normal.value!)} className={colour as string} strokeWidth={thickness} />
                    ))}
                </g>
              ))
            : pieces.map((piece) => (
                <g key={piece[0]}>
                  <polygon points={[...piece.map((n) => at(n, 'temperature_max')), ...[...piece].reverse().map((n) => at(n, 'temperature_min'))].join(' ')} className="fill-heat/25" />
                  <polyline points={piece.map((n) => at(n, 'temperature_mean')).join(' ')} fill="none" className="stroke-heat" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
                  {piece.length === 1 && <circle cx={x(piece[0]!)} cy={y(months[piece[0]!]!.temperature_mean!.value!)} r={4} className="fill-heat" />}
                </g>
              ))}
          {months.map((month, n) => (
            <rect key={month.month} x={box.start + n * slot} y={box.top} width={slot} height={box.bottom - box.top} className="fill-transparent hover:fill-ink/10">
              <title>
                {[
                  name(month.month),
                  ...(kind === 'rain'
                    ? [describe(month.rainfall, t('rain.title')), describe(month.rainfall_normal, t('rain.normal'))]
                    : [describe(month.temperature_max, '↑'), describe(month.temperature_mean, '–'), describe(month.temperature_min, '↓')]),
                ].join('\n')}
              </title>
            </rect>
          ))}
        </svg>
      </div>
      <figcaption className="mt-2 text-sm leading-relaxed text-muted">{t(`${kind}.legend`)}</figcaption>
    </figure>
  );
}

/** Rounded at the top only: a bar stands on the axis. */
function barPath(left: number, top: number, width: number, bottom: number) {
  const r = Math.min(4, width / 2, bottom - top);
  return `M${left},${bottom}V${top + r}Q${left},${top} ${left + r},${top}H${left + width - r}Q${left + width},${top} ${left + width},${top + r}V${bottom}Z`;
}
