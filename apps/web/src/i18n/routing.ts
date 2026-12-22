import { createNavigation } from 'next-intl/navigation';
import { defineRouting } from 'next-intl/routing';

// Adding a language: one entry in each map, plus its file in packages/i18n/messages.
export const directions = { ar: 'rtl', en: 'ltr' } as const;
export const languageNames = { ar: 'العربية', en: 'English' } as const;

export type Locale = keyof typeof directions;
export const locales = Object.keys(directions) as Locale[];

// Arabic is the product default, whatever language the browser announces.
export const routing = defineRouting({ locales, defaultLocale: 'ar', localeDetection: false });
export const { Link, usePathname } = createNavigation(routing);
