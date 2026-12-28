import ar from '@climact/i18n/ar.json';
import en from '@climact/i18n/en.json';
import type { SupabaseClient } from '@supabase/supabase-js';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { IntlProvider } from 'use-intl';
import { type Language, startLanguage } from './language';
import { Home } from './home';
import { FailedScreen, SignInScreen, StartingScreen, TwoStepScreen } from './screens';
import { type Account, connect, savedAccount, signOut, type SignInResult } from './session';
import { recoverPhotos } from './photos';
import { openStorage, type Storage, StorageError, type StorageProblem } from './storage';

type Place = { at: 'signIn' } | { at: 'code'; factorId: string } | { at: 'home'; account: Account };

function Main({ client, storage, account }: { client: SupabaseClient; storage: Storage; account: Account | null }) {
  const [place, setPlace] = useState<Place>(account ? { at: 'home', account } : { at: 'signIn' });
  const [email, setEmail] = useState('');

  useEffect(() => {
    // The session is renewed only while the app is in front.
    const follow = (state: string) => {
      if (state !== 'active') return void client.auth.stopAutoRefresh();
      void client.auth.startAutoRefresh();
    };
    follow('active');
    const subscription = AppState.addEventListener('change', follow);
    return () => {
      subscription.remove();
      void client.auth.stopAutoRefresh();
    };
  }, [client]);

  const done = (result: Exclude<SignInResult, { problem: unknown }>) =>
    setPlace('account' in result ? { at: 'home', account: result.account } : { at: 'code', factorId: result.factorId });
  const leave = () => {
    setEmail('');
    void signOut(client, storage).finally(() => setPlace({ at: 'signIn' }));
  };

  if (place.at === 'signIn') return <SignInScreen client={client} storage={storage} email={email} onDone={done} />;
  if (place.at === 'code') return <TwoStepScreen client={client} storage={storage} factorId={place.factorId} onDone={done} onCancel={leave} />;
  const { account: current } = place;
  return (
    <Home
      client={client}
      storage={storage}
      account={current}
      onSignOut={leave}
      onSignIn={() => {
        setEmail(current.email);
        setPlace({ at: 'signIn' });
      }}
    />
  );
}

type Opened = { client: SupabaseClient; storage: Storage; account: Account | null } | { problem: StorageProblem };

async function open(): Promise<Opened> {
  try {
    const storage = await openStorage();
    await recoverPhotos(storage);
    return { storage, client: connect(storage), account: await savedAccount(storage) };
  } catch (error) {
    return { problem: error instanceof StorageError ? error.problem : 'failed' };
  }
}

export function App() {
  const [language, setLanguage] = useState<Language | null>(null);
  const [opened, setOpened] = useState<Opened>();

  useEffect(() => {
    void (async () => {
      const chosen = await startLanguage().catch((): Language => 'ar');
      if (!chosen) return; // restarting
      setLanguage(chosen);
      setOpened(await open());
    })();
  }, []);

  if (!language) return null;
  return (
    <SafeAreaProvider>
      <StatusBar style="auto" />
      <IntlProvider locale={language} messages={language === 'ar' ? ar : en} timeZone="Asia/Baghdad">
        {!opened ? <StartingScreen /> : 'problem' in opened ? <FailedScreen problem={opened.problem} /> : <Main {...opened} />}
      </IntlProvider>
    </SafeAreaProvider>
  );
}
