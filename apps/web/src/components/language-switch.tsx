'use client';

import { useLocale } from 'next-intl';
import { languageNames, Link, locales, usePathname } from '@/i18n/routing';

export function LanguageSwitch({ label }: { label: string }) {
  const current = useLocale();
  const pathname = usePathname();
  return (
    <nav aria-label={label} className="flex gap-1">
      {locales.map((locale) => (
        <Link
          key={locale}
          href={pathname}
          locale={locale}
          lang={locale}
          aria-current={locale === current ? 'true' : undefined}
          className="rounded-md px-3 py-2 hover:text-sun aria-[current]:bg-foam/15 aria-[current]:font-semibold"
        >
          {languageNames[locale]}
        </Link>
      ))}
    </nav>
  );
}
