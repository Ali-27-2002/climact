import { countries } from './organization-rules';

export type CountryCode = (typeof countries)[number];
type Bounds = [west: number, south: number, east: number, north: number];

/** What the map shows before there is a site. Rough on purpose: a view and not a border, and never used to judge where a place lies. */
export const countryBounds: Record<CountryCode, Bounds> = {
  IQ: [38.7, 29, 48.8, 37.5], AE: [51.3, 22.5, 56.5, 26.2], BH: [50.3, 25.5, 50.9, 26.4], DJ: [41.7, 10.9, 43.5, 12.8],
  DZ: [-8.7, 18.9, 12, 37.2], EG: [24.6, 21.9, 37, 31.8], IR: [44, 25, 63.4, 39.8], JO: [34.9, 29.1, 39.4, 33.4],
  KW: [46.5, 28.5, 48.5, 30.2], LB: [35, 33, 36.7, 34.7], LY: [9.3, 19.5, 25.2, 33.2], MA: [-17.2, 20.8, -1, 36],
  MR: [-17.1, 14.7, -4.8, 27.3], OM: [51.9, 16.6, 59.9, 26.5], PS: [34.1, 31.2, 35.6, 32.6], QA: [50.7, 24.4, 51.7, 26.2],
  SA: [34.5, 16.3, 55.7, 32.2], SD: [21.8, 8.6, 38.7, 22.3], SO: [40.9, -1.7, 51.5, 12], SY: [35.6, 32.3, 42.4, 37.4],
  TN: [7.5, 30.2, 11.7, 37.6], TR: [25.6, 35.8, 44.9, 42.2], YE: [42.5, 12.1, 54.6, 19],
};
export const readCountry = (code: string): CountryCode => countries.find((one) => one === code) ?? 'IQ';
