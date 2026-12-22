import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/routing';
import { LanguageSwitch } from './language-switch';

export function SiteHeader() {
  const t = useTranslations('app');
  return (
    <header className="border-b border-line bg-surface">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-4 px-4 py-3 sm:px-6">
        <Link href="/" className="me-auto py-2 text-lg font-semibold text-river">
          {t('name')}
        </Link>
        {/* Leads to sign-in when nobody is signed in, so the header can stay static. */}
        <Link href="/account" prefetch={false} className="px-2 py-2">
          {t('account')}
        </Link>
        <LanguageSwitch label={t('language')} />
      </div>
    </header>
  );
}
