import globals from 'globals';
import react from 'eslint-plugin-react';
import hooks from 'eslint-plugin-react-hooks';

export default [
  { files: ["public/*sw.js"], languageOptions: { globals: globals.serviceworker } },
  { files: ["public/firebase-messaging-sw.js"], languageOptions: { globals: { firebase: "readonly" } } },
  { files: ["src/utils/env.js"], languageOptions: { globals: { process: "readonly" } } },
  {
    files: ['src/**/*.{js,jsx}', 'scripts/**/*.js', '*.config.js', 'public/*.js', '*.mjs'],
    languageOptions: {
      globals: globals.browser,
      parserOptions: { ecmaFeatures: { jsx: true } }
    },
    plugins: { react, 'react-hooks': hooks },
    rules: {
      'no-undef': 'error',
      'no-dupe-keys': 'error',
      'no-unreachable': 'error',
      'no-const-assign': 'error',
      'no-dupe-args': 'error',
      'no-func-assign': 'error',
      'react/jsx-no-undef': 'error',
      'react/jsx-no-duplicate-props': 'error',
      'react-hooks/rules-of-hooks': 'error'
    }
  },
  {
    files: ['**/*.test.js', 'scripts/**/*.js', '*.config.js', '*.mjs'],
    languageOptions: { globals: globals.node }
  }
];
