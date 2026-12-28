import type { SupabaseClient } from '@supabase/supabase-js';
import { useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { chooseLanguage } from './language';
import { type Account, passTwoStep, signIn, type SignInProblem, type SignInResult } from './session';
import type { Storage, StorageProblem } from './storage';
import { Alert, Button, Field, Screen, Text, Title } from './ui';

type Connection = { client: SupabaseClient; storage: Storage };

function LanguageButton() {
  const t = useTranslations('mobile');
  const other = useLocale() === 'ar' ? 'en' : 'ar';
  return <Button quiet label={t('otherLanguage')} onPress={() => void chooseLanguage(other)} />;
}

function Problem({ problem }: { problem: SignInProblem }) {
  const t = useTranslations();
  if (problem === 'offline') return <Alert>{t('mobile.offline')}</Alert>;
  if (problem === 'email') return <Alert>{t('auth.invalid.email')}</Alert>;
  if (problem === 'password') return <Alert>{t('auth.invalid.required')}</Alert>;
  return <Alert>{t(`auth.problems.${problem}`)}</Alert>;
}

/** Runs one attempt at a time and keeps what went wrong. */
function useAttempt(onDone: (result: Exclude<SignInResult, { problem: SignInProblem }>) => void) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<SignInProblem>();
  async function attempt(work: () => Promise<SignInResult>) {
    setBusy(true);
    setProblem(undefined);
    const result = await work().catch((): SignInResult => ({ problem: 'unavailable' }));
    setBusy(false);
    if ('problem' in result) setProblem(result.problem);
    else onDone(result);
  }
  return { busy, problem, attempt };
}

export function SignInScreen({ client, storage, email: known = '', onDone }: Connection & { email?: string; onDone: Parameters<typeof useAttempt>[0] }) {
  const t = useTranslations();
  const [email, setEmail] = useState(known);
  const [password, setPassword] = useState('');
  const { busy, problem, attempt } = useAttempt(onDone);
  const submit = () => void attempt(() => signIn(client, storage, { email, password }));
  return (
    <Screen>
      <Title>{t('auth.signIn.title')}</Title>
      {problem && <Problem problem={problem} />}
      <Field label={t('auth.fields.email')} value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" />
      <Field label={t('auth.fields.password')} value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" autoComplete="current-password" onSubmitEditing={submit} />
      <Button label={busy ? t('mobile.wait') : t('auth.signIn.submit')} busy={busy} onPress={submit} />
      <Text tone="muted">{t('mobile.noAccount')}</Text>
      <LanguageButton />
    </Screen>
  );
}

export function TwoStepScreen({ client, storage, factorId, onDone, onCancel }: Connection & { factorId: string; onDone: Parameters<typeof useAttempt>[0]; onCancel: () => void }) {
  const t = useTranslations();
  const [code, setCode] = useState('');
  const { busy, problem, attempt } = useAttempt(onDone);
  const submit = () => void attempt(() => passTwoStep(client, storage, factorId, code));
  return (
    <Screen>
      <Title>{t('twoStep.title')}</Title>
      <Text>{t('twoStep.ask')}</Text>
      {problem && <Problem problem={problem} />}
      <Field label={t('twoStep.code')} value={code} onChangeText={setCode} keyboardType="number-pad" autoComplete="one-time-code" onSubmitEditing={submit} />
      <Button label={busy ? t('mobile.wait') : t('twoStep.continue')} busy={busy} onPress={submit} />
      <Button quiet label={t('mobile.cancel')} onPress={onCancel} />
    </Screen>
  );
}

export function HomeScreen({ account, ended, onSignIn, onSignOut }: { account: Account; ended: boolean; onSignIn: () => void; onSignOut: () => void }) {
  const t = useTranslations();
  return (
    <Screen>
      <Title>{t('app.name')}</Title>
      <Text>
        {t('mobile.signedInAs')} {account.email}
      </Text>
      {ended && (
        <>
          <Alert>{t('mobile.signInAgain')}</Alert>
          <Button label={t('mobile.signInButton')} onPress={onSignIn} />
        </>
      )}
      <Text>{t('mobile.nothingYet')}</Text>
      <Text tone="muted">{t('mobile.encrypted')}</Text>
      <LanguageButton />
      <Button quiet label={t('auth.account.signOut')} onPress={onSignOut} />
    </Screen>
  );
}

export function FailedScreen({ problem }: { problem: StorageProblem }) {
  const t = useTranslations('mobile.failed');
  return (
    <Screen>
      <Title>{t('title')}</Title>
      <Alert>{t(problem)}</Alert>
    </Screen>
  );
}

export function StartingScreen() {
  const t = useTranslations('mobile');
  return (
    <Screen>
      <Text tone="muted">{t('starting')}</Text>
    </Screen>
  );
}
