import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { TwoStepForm } from '@/components/two-step-form';
import { Link } from '@/i18n/routing';
import { requireUser } from '@/lib/supabase';
import { setUpTwoStep, turnOffTwoStep } from '@/lib/two-step-actions';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('twoStep'))('title') };
}

export default async function TwoStepSettingsPage({ params }: PageProps<'/[locale]/account/two-step'>) {
  const { factor } = await requireUser((await params).locale);
  const t = await getTranslations('twoStep');
  return (
    <section className="mx-auto max-w-md py-14">
      <h1 className="text-3xl font-semibold">{t('title')}</h1>
      {factor ? (
        <>
          <p role="status" className="mt-6 border-s-4 border-reed ps-4 leading-relaxed">
            {t('isOn')}
          </p>
          <h2 className="mt-10 text-xl font-semibold">{t('turnOffTitle')}</h2>
          <TwoStepForm key="off" action={turnOffTwoStep} submit={t('turnOff')} />
        </>
      ) : (
        <>
          <p className="mt-4 leading-relaxed text-muted">{t('why')}</p>
          <TwoStepForm key="on" action={setUpTwoStep} submit={t('turnOn')} start={t('start')} />
        </>
      )}
      <Link href="/account" className="mt-6 inline-block py-1 text-river underline underline-offset-4">
        {t('back')}
      </Link>
    </section>
  );
}
