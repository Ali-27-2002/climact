import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/routing';
import { signOut } from '@/lib/auth-actions';
import { displayName } from '@/lib/organization-rules';
import { myOrganizations } from '@/lib/organizations';
import { requireUser } from '@/lib/supabase';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('auth'))('account.title') };
}

export default async function AccountPage({ params }: PageProps<'/[locale]/account'>) {
  const { locale } = await params;
  const { supabase, user } = await requireUser(locale);
  const t = await getTranslations('auth');
  const { data: profile, error } = await supabase.from('profiles').select('full_name').eq('id', user.id).single();
  if (error) throw new Error(`profile could not be read: ${error.code}`);

  const organizations = await myOrganizations(locale);
  const o = await getTranslations('organizations');

  return (
    <section className="mx-auto max-w-md py-14">
      <h1 className="text-3xl font-semibold">{t('account.title')}</h1>
      <dl className="mt-8 grid gap-5 rounded-lg border border-line bg-surface p-5">
        <div>
          <dt className="text-muted">{t('fields.fullName')}</dt>
          <dd className="mt-1 font-semibold">{profile.full_name}</dd>
        </div>
        <div>
          <dt className="text-muted">{t('fields.email')}</dt>
          <dd className="mt-1 font-semibold break-all">
            <bdi>{user.email}</bdi>
          </dd>
        </div>
      </dl>
      <h2 className="mt-10 text-xl font-semibold">{o('title')}</h2>
      {organizations.length ? (
        <ul className="mt-3 grid gap-1">
          {organizations.map((organization) => (
            <li key={organization.id}>
              <Link href={`/o/${organization.slug}`} className="block py-2 text-river underline underline-offset-4">
                <bdi>{displayName(organization, locale)}</bdi>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-muted">{o('none')}</p>
      )}
      <Link href="/organizations/new" className="mt-3 inline-block py-2 text-river underline underline-offset-4">
        {o('create.title')}
      </Link>
      <p className="mt-4 leading-relaxed text-muted">{t('account.next')}</p>
      <div className="mt-10 flex flex-wrap items-center gap-6">
        <form action={signOut}>
          <input type="hidden" name="locale" value={locale} />
          <button className="cursor-pointer rounded-md bg-river px-5 py-3 font-semibold text-ground">{t('account.signOut')}</button>
        </form>
        <Link href="/reset-password" className="py-2 text-river underline underline-offset-4">
          {t('account.changePassword')}
        </Link>
        <Link href="/account/two-step" className="py-2 text-river underline underline-offset-4">
          {(await getTranslations('twoStep'))('title')}
        </Link>
      </div>
    </section>
  );
}
