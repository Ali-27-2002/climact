import type { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { getTranslations } from 'next-intl/server';
import { AuthForm } from '@/components/auth-form';
import { Link, type Locale } from '@/i18n/routing';
import { requestReset } from '@/lib/auth-actions';

export async function generateMetadata({ params }: PageProps<'/[locale]/forgot-password'>): Promise<Metadata> {
  const { locale } = await params;
  return { title: (await getTranslations({ locale: locale as Locale, namespace: 'auth' }))('forgot.title') };
}

export default async function ForgotPasswordPage({ params }: PageProps<'/[locale]/forgot-password'>) {
  setRequestLocale((await params).locale as Locale);
  const t = await getTranslations('auth');
  return (
    <section className="mx-auto max-w-md py-14">
      <h1 className="text-3xl font-semibold">{t('forgot.title')}</h1>
      <p className="mt-4 leading-relaxed text-muted">{t('forgot.text')}</p>
      <AuthForm action={requestReset} fields={['email']} submit={t('forgot.submit')} sent={t('forgot.sent')} />
      <Link href="/sign-in" className="mt-6 inline-block py-1 text-river underline underline-offset-4">
        {t('forgot.back')}
      </Link>
    </section>
  );
}
