import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/routing';
import { LanguageSwitch } from './language-switch';

export function SiteHeader() {
  const t = useTranslations('app');
  return (
    <header className="border-b border-line bg-surface">
      <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3 sm:px-6">
        <Link href="/" className="py-2 text-lg font-semibold text-river">
          {t('name')}
        </Link>
        <LanguageSwitch label={t('language')} />
      </div>
    </header>
  );
}
