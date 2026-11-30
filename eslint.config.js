/**
 * ESLint flat config — self-contained (no plugin packages) so linting works anywhere ESLint is installed.
 * Core correctness rules only; formatting is left to the editor.
 */
const shared = {
  AbortController: 'readonly', AbortSignal: 'readonly', Buffer: 'readonly', console: 'readonly', crypto: 'readonly', fetch: 'readonly', FormData: 'readonly',
  Intl: 'readonly', process: 'readonly', setTimeout: 'readonly', clearTimeout: 'readonly', setInterval: 'readonly', clearInterval: 'readonly',
  structuredClone: 'readonly', TextEncoder: 'readonly', URL: 'readonly', URLSearchParams: 'readonly', queueMicrotask: 'readonly',
};
const browser = {
  window: 'readonly', document: 'readonly', localStorage: 'readonly', navigator: 'readonly', ResizeObserver: 'readonly', PopStateEvent: 'readonly',
  HTMLElement: 'readonly', Event: 'readonly', location: 'readonly', history: 'readonly', getComputedStyle: 'readonly',
};

const rules = {
  'no-undef': 'error',
  'no-unused-vars': ['error', { args: 'after-used', argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' }],
  'no-unreachable': 'error',
  'no-dupe-keys': 'error',
  'no-duplicate-case': 'error',
  'no-self-assign': 'error',
  'no-constant-condition': ['error', { checkLoops: false }],
  'no-cond-assign': 'error',
  'no-fallthrough': 'error',
  'no-redeclare': 'error',
  'no-shadow-restricted-names': 'error',
  'no-unsafe-finally': 'error',
  'no-useless-catch': 'error',
  'no-var': 'error',
  'prefer-const': 'error',
  eqeqeq: ['error', 'smart'],
  'no-eval': 'error',
  'no-implied-eval': 'error',
  'no-new-func': 'error',
};

export default [
  { ignores: ['**/node_modules/**', 'web/dist/**', 'storage/**', 'tests/e2e/artifacts/**', 'server/seed-assets/**'] },
  {
    files: ['server/**/*.js', 'tests/**/*.mjs', 'eslint.config.js', 'scripts/**/*.mjs'],
    languageOptions: { ecmaVersion: 2024, sourceType: 'module', globals: shared },
    rules,
  },
  {
    files: ['web/**/*.{js,jsx}'],
    languageOptions: { ecmaVersion: 2024, sourceType: 'module', globals: { ...shared, ...browser }, parserOptions: { ecmaFeatures: { jsx: true } } },
    rules, // ESLint ≥ 10 tracks JSX references, so no-unused-vars works without eslint-plugin-react
  },
];
