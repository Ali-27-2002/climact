import { reloadAppAsync } from 'expo';
import { getLocales } from 'expo-localization';
import * as SecureStore from 'expo-secure-store';
import { I18nManager } from 'react-native';

export type Language = 'ar' | 'en';
// Outside the database, because the message that the database cannot be opened needs a language too.
const CHOSEN = 'climact.language';
const RESTARTED = 'climact.restarted-for';

async function restartIn(language: Language) {
  await SecureStore.setItemAsync(RESTARTED, language);
  I18nManager.allowRTL(language === 'ar');
  I18nManager.forceRTL(language === 'ar');
  await reloadAppAsync();
}

/** The language to show, or null while the app restarts: Android mirrors the layout only at start. */
export async function startLanguage(): Promise<Language | null> {
  const chosen = await SecureStore.getItemAsync(CHOSEN);
  const language = chosen === 'ar' || chosen === 'en' ? chosen : getLocales()[0]?.languageCode === 'en' ? 'en' : 'ar';
  if (I18nManager.isRTL === (language === 'ar')) return language;
  // At most one restart per language, so that a phone that refuses to mirror still opens.
  if ((await SecureStore.getItemAsync(RESTARTED)) === language) return language;
  await restartIn(language);
  return null;
}

export async function chooseLanguage(language: Language) {
  await SecureStore.setItemAsync(CHOSEN, language);
  await restartIn(language);
}
