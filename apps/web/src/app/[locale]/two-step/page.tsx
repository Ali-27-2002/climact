import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { redirect } from 'next/navigation';
import { TwoStepForm } from '@/components/two-step-form';
import { signOut } from '@/lib/auth-actions';
import { safeNext } from '@/lib/auth-rules';
import { currentUser } from '@/lib/supabase';
import { passTwoStep } from '@/lib/two-step-actions';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('twoStep'))('title') };
}

/** Second step of signing in. */
export default async function TwoStepPage({ params, searchParams }: PageProps<'/[locale]/two-step'>) {
  const { locale } = await params;
  const wanted = (await searchParams).next;
  const next = safeNext(typeof wanted === 'string' ? wanted : `/${locale}/account`);
  const current = await currentUser();
  if (!current) redirect(`/${locale}/sign-in`);
  if (current.secondStepDone) redirect(next);
  const t = await getTranslations('twoStep');
  const account = await getTranslations('auth.account');
  return (
    <section className="mx-auto max-w-md py-14">
      <h1 className="text-3xl font-semibold">{t('title')}</h1>
      <p className="mt-4 leading-relaxed text-muted">{t('ask')}</p>
      <TwoStepForm action={passTwoStep} submit={t('continue')} next={next} />
      <form action={signOut} className="mt-6">
        <input type="hidden" name="locale" value={locale} />
        <button className="cursor-pointer py-1 text-river underline underline-offset-4">{account('signOut')}</button>
      </form>
    </section>
  );
}
