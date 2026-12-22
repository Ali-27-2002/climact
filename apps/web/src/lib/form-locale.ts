import { hasLocale } from 'next-intl';
import { routing } from '@/i18n/routing';

/** The language a form was sent from; anything unknown becomes the default. */
export const localeOf = (form: FormData) => {
  const locale = form.get('locale');
  return hasLocale(routing.locales, locale) ? locale : routing.defaultLocale;
};
