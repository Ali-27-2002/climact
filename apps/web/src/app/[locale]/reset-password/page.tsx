import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { AuthForm } from '@/components/auth-form';
import { setPassword } from '@/lib/auth-actions';
import { requireUser } from '@/lib/supabase';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('auth'))('reset.title') };
}

export default async function ResetPasswordPage({ params }: PageProps<'/[locale]/reset-password'>) {
  await requireUser((await params).locale, 'reset-password');
  const t = await getTranslations('auth');
  return (
    <section className="mx-auto max-w-md py-14">
      <h1 className="text-4xl leading-snug font-semibold">{t('reset.title')}</h1>
      <p className="mt-4 leading-relaxed text-muted">{t('reset.text')}</p>
      <AuthForm action={setPassword} fields={['password']} submit={t('reset.submit')} newPassword />
    </section>
  );
}
