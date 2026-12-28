import expo from 'eslint-config-expo/flat.js';

const config = [...expo, { ignores: ['dist/**', '.expo/**', 'android/**', 'ios/**'] }];
export default config;
