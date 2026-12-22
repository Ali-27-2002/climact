import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { AuthForm } from '@/components/auth-form';
import { Link } from '@/i18n/routing';
import { signUp } from '@/lib/auth-actions';
import { safeNext } from '@/lib/auth-rules';
import { redirectIfSignedIn } from '@/lib/supabase';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('auth'))('signUp.title') };
}

export default async function SignUpPage({ params, searchParams }: PageProps<'/[locale]/sign-up'>) {
  const { locale } = await params;
  const query = await searchParams;
  const next = safeNext(query.next, `/${locale}/account`);
  await redirectIfSignedIn(next);
  // Someone who came from an invitation keeps it when choosing the other form.
  const other = { pathname: '/sign-in', query: next.includes('/invite/') ? { next } : {} };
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
        next={next}
      />
      <Link href={other} className="mt-6 inline-block py-1 text-river underline underline-offset-4">
        {t('signUp.haveAccount')}
      </Link>
    </section>
  );
}
