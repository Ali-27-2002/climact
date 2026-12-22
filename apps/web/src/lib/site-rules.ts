import { z } from 'zod';
import { emptyAsNull } from './organization-rules';
import { latinDigits } from './project-rules';

export type Position = [longitude: number, latitude: number];
export type Shape =
  | { type: 'Point'; coordinates: Position }
  | { type: 'Polygon'; coordinates: Position[][] }
  | { type: 'MultiPolygon'; coordinates: Position[][][] };

export const shapeProblems = [
  'missing', 'notGeoJson', 'several', 'kind', 'system', 'numbers', 'range', 'ring', 'crosses', 'tooLarge',
] as const;
export type ShapeProblem = (typeof shapeProblems)[number];

export const maxCorners = 5000;
type Result = { shape: Shape } | { problem: ShapeProblem };

class Refused extends Error {
  constructor(readonly problem: ShapeProblem) {
    super(problem);
  }
}
const refuse = (problem: ShapeProblem): never => {
  throw new Refused(problem);
};

function position(value: unknown): Position {
  if (!Array.isArray(value) || value.length < 2 || !value.every(Number.isFinite)) return refuse('numbers');
  const [longitude, latitude] = value as number[]; // a height, if there is one, is left out
  if (Math.abs(longitude!) > 180 || Math.abs(latitude!) > 90) return refuse('range');
  const round = (n: number) => Math.round(n * 1e7) / 1e7; // about a centimetre
  return [round(longitude!), round(latitude!)];
}
function ring(value: unknown): Position[] {
  if (!Array.isArray(value)) return refuse('numbers');
  const corners = value.map(position);
  const [first, last] = [corners[0], corners.at(-1)];
  if (corners.length < 4 || first![0] !== last![0] || first![1] !== last![1]) return refuse('ring');
  return corners;
}
function polygon(value: unknown): Position[][] {
  return Array.isArray(value) && value.length ? value.map(ring) : refuse('numbers');
}

type Json = { type?: unknown; features?: unknown; geometry?: unknown; coordinates?: unknown; crs?: { properties?: { name?: unknown } } };

/** Reads one point or area. Whether an outline crosses itself is decided by the database. */
export function readShape(text: string): Result {
  try {
    if (!text.trim()) return { problem: 'missing' };
    let json: Json;
    try {
      json = JSON.parse(text.replace(/^\uFEFF/, ''));
    } catch {
      return { problem: 'notGeoJson' };
    }
    // Older files may name another coordinate system; reading them as degrees would put the site elsewhere.
    const system = json?.crs?.properties?.name;
    if (system !== undefined && !/(CRS84|EPSG:+4326)$/.test(String(system))) return { problem: 'system' };
    if (json?.type === 'FeatureCollection') {
      if (!Array.isArray(json.features) || !json.features.length) return { problem: 'missing' };
      if (json.features.length > 1) return { problem: 'several' };
      json = json.features[0];
    }
    if (json?.type === 'Feature') json = json.geometry as Json;
    if (typeof json?.type !== 'string') return { problem: 'notGeoJson' };
    const { type, coordinates } = json;
    if (type === 'Point') return { shape: { type, coordinates: position(coordinates) } };
    if (type !== 'Polygon' && type !== 'MultiPolygon') return { problem: 'kind' };
    const shape: Shape =
      type === 'Polygon'
        ? { type, coordinates: polygon(coordinates) }
        : { type, coordinates: Array.isArray(coordinates) && coordinates.length ? coordinates.map(polygon) : refuse('numbers') };
    return positions(shape).length > maxCorners ? { problem: 'tooLarge' } : { shape };
  } catch (error) {
    if (error instanceof Refused) return { problem: error.problem };
    throw error;
  }
}

export const positions = (shape: Shape): Position[] =>
  shape.type === 'Point' ? [shape.coordinates] : shape.type === 'Polygon' ? shape.coordinates.flat() : shape.coordinates.flat(2);

/** West, south, east, north of everything given. */
export function boundsOf(shapes: Shape[]): [number, number, number, number] | null {
  const all = shapes.flatMap(positions);
  if (!all.length) return null;
  return all.reduce<[number, number, number, number]>(
    ([w, s, e, n], [x, y]) => [Math.min(w, x), Math.min(s, y), Math.max(e, x), Math.max(n, y)],
    [180, 90, -180, -90],
  );
}

/** A coordinate as typed, in Arabic or Latin digits. */
export function readDegrees(text: string, limit: 90 | 180) {
  const plain = latinDigits(text);
  const degrees = /^-?\d{1,3}(\.\d+)?$/.test(plain) ? Number(plain) : NaN;
  return Math.abs(degrees) <= limit ? degrees : null;
}

/** Which refusal of the database is about the shape. */
export const shapeProblemOf = (message: string): ShapeProblem | undefined =>
  ({ valid: 'crosses', type: 'kind', range: 'range', size: 'tooLarge' } as const)[
    message.match(/sites_geom_(valid|type|range|size)/)?.[1] as 'valid'
  ];

export type SiteField = 'code' | 'name' | 'name_ar';
export type SiteFormState = {
  status: 'idle' | 'saved' | 'error';
  problem?: 'denied' | 'unavailable' | 'codeTaken';
  shape?: ShapeProblem;
  fields?: SiteField[];
  values?: Partial<Record<SiteField | 'restricted', string>>;
};
export const siteSchema = z.object({
  code: z.string().trim().min(1).max(40),
  name: z.string().trim().min(2).max(300),
  name_ar: emptyAsNull(z.string().trim().min(2).max(300)),
});
