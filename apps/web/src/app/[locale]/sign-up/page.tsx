import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { AuthForm } from '@/components/auth-form';
import { Link } from '@/i18n/routing';
import { signUp } from '@/lib/auth-actions';
import { redirectIfSignedIn } from '@/lib/supabase';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('auth'))('signUp.title') };
}

export default async function SignUpPage({ params }: PageProps<'/[locale]/sign-up'>) {
  await redirectIfSignedIn((await params).locale);
  const t = await getTranslations('auth');
  return (
    <section className="mx-auto max-w-md py-14">
      <h1 className="text-3xl font-semibold">{t('signUp.title')}</h1>
      <AuthForm
        action={signUp}
        fields={['fullName', 'email', 'password']}
        submit={t('signUp.submit')}
        newPassword
        sent={t('signUp.sent')}
      />
      <Link href="/sign-in" className="mt-6 inline-block py-1 text-river underline underline-offset-4">
        {t('signUp.haveAccount')}
      </Link>
    </section>
  );
}
