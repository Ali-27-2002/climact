import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/routing';
import { Mark } from './art';
import { LanguageSwitch } from './language-switch';

export function SiteHeader() {
  const t = useTranslations('app');
  return (
    <header className="on-night bg-night text-foam">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-3 px-4 py-3 sm:px-6">
        <Link href="/" className="me-auto flex items-center gap-2.5 py-1 font-display text-2xl font-semibold text-sun">
          <Mark className="size-9" />
          {t('name')}
        </Link>
        {/* Leads to sign-in when nobody is signed in, so the header can stay static. */}
        <Link href="/account" prefetch={false} className="rounded-md px-2 py-2 hover:text-sun">
          {t('account')}
        </Link>
        <LanguageSwitch label={t('language')} />
      </div>
      <div className="presses" />
    </header>
  );
}
