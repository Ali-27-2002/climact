import { currencies } from './project-rules';

export const currencyOptions = (locale: string) => {
  const names = new Intl.DisplayNames([locale], { type: 'currency' });
  return currencies.map((code) => ({ code, name: names.of(code) ?? code }));
};
