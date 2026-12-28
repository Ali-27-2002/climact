// The preset's own list of packages to translate, plus ours and the ones that ship modern modules only.
const translate =
  '(jest-)?react-native|@react-native(-community)?|expo(nent)?|@expo(nent)?/.*|@climact/.*|use-intl|intl-messageformat|@formatjs/.*|@supabase/.*';

module.exports = {
  preset: 'jest-expo/android', // the only system the app is built for so far
  testMatch: ['<rootDir>/tests/**/*.test.ts?(x)'],
  testTimeout: 30_000, // the first screen loads all of React Native, which takes a while on a busy computer
  transformIgnorePatterns: [`node_modules/(?!(${translate}))`],
};
