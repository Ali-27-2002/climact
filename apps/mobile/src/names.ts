import { useLocale } from 'use-intl';

/** The Arabic name in Arabic, if there is one. */
export function useName() {
  const locale = useLocale();
  return ({ name, name_ar }: { name: string; name_ar: string | null }) => (locale === 'ar' && name_ar) || name;
}
