import { countries } from './organization-rules';

export const countryName = (code: string, locale: string) =>
  new Intl.DisplayNames([locale], { type: 'region' }).of(code) ?? code;

export const countryOptions = (locale: string) => countries.map((code) => ({ code, name: countryName(code, locale) }));
