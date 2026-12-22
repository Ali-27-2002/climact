import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/routing';

export default function NotFound() {
  const t = useTranslations('notFound');
  return (
    <section className="py-20">
      <h1 className="text-3xl font-semibold">{t('title')}</h1>
      <p className="mt-4 text-muted">{t('text')}</p>
      <Link href="/" className="mt-8 inline-block py-2 font-semibold text-river underline underline-offset-4">
        {t('home')}
      </Link>
    </section>
  );
}
