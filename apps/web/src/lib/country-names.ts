import { countries, zones } from './organization-rules';

export const countryName = (code: string, locale: string) =>
  new Intl.DisplayNames([locale], { type: 'region' }).of(code) ?? code;

/** People know a time zone by its country, not by the city it is named after. */
export function zoneName(zone: string, locale: string) {
  const country = countries.find((code) => zones[code] === zone);
  return country ? countryName(country, locale) : zone;
}

const offset = (zone: string, locale: string) =>
  new Intl.DateTimeFormat(locale, { timeZone: zone, timeZoneName: 'shortOffset' })
    .formatToParts()
    .find(({ type }) => type === 'timeZoneName')!.value;
export const zoneOptions = (locale: string) =>
  countries.map((code) => ({ code: zones[code], name: `${countryName(code, locale)} (${offset(zones[code], locale)})` }));

export const countryOptions = (locale: string) => countries.map((code) => ({ code, name: countryName(code, locale) }));
