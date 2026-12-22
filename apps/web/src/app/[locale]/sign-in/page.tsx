import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { AuthForm } from '@/components/auth-form';
import { Link } from '@/i18n/routing';
import { signIn } from '@/lib/auth-actions';
import { safeNext } from '@/lib/auth-rules';
import { redirectIfSignedIn } from '@/lib/supabase';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('auth'))('signIn.title') };
}

export default async function SignInPage({ params, searchParams }: PageProps<'/[locale]/sign-in'>) {
  const { locale } = await params;
  const query = await searchParams;
  const next = safeNext(query.next, `/${locale}/account`);
  await redirectIfSignedIn(next);
  // Someone who came from an invitation keeps it when choosing the other form.
  const other = { pathname: '/sign-up', query: next.includes('/invite/') ? { next } : {} };
  const t = await getTranslations('auth');
  return (
    <section className="mx-auto max-w-md py-14">
      <h1 className="text-3xl font-semibold">{t('signIn.title')}</h1>
      {query.link === 'invalid' && (
        <p role="alert" className="mt-6 border-s-4 border-alarm ps-4 leading-relaxed">
          {t('problems.linkExpired')}
        </p>
      )}
      <AuthForm action={signIn} fields={['email', 'password']} submit={t('signIn.submit')} next={next} />
      <div className="mt-6 grid justify-items-start gap-2 text-river underline underline-offset-4">
        <Link href="/forgot-password" className="py-1">
          {t('signIn.forgot')}
        </Link>
        <Link href={other} className="py-1">
          {t('signIn.create')}
        </Link>
      </div>
    </section>
  );
}
