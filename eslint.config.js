import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      'dist/',
      'reference/',
      'coverage/',
      'test-results/',
      'playwright-report/',
      '.claude/worktrees/',
    ],
  },
  ...tseslint.configs.recommended,
  {
    languageOptions: { parserOptions: { tsconfigRootDir: import.meta.dirname } },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/ban-ts-comment': [
        'error',
        { 'ts-expect-error': 'allow-with-description', 'ts-ignore': true, 'ts-nocheck': true },
      ],
    },
  },
  {
    files: ['src/**'],
    rules: {
      'no-restricted-syntax': [
        'error',
        { selector: 'ExportDefaultDeclaration', message: 'Named exports only.' },
      ],
    },
  },
  {
    // Pure-logic modules touch no DOM, timers or network.
    files: ['src/{schema,geometry,graph,filter,history,tidy,sync}/**'],
    rules: {
      'no-restricted-globals': [
        'error',
        ...[
          'window',
          'document',
          'localStorage',
          'sessionStorage',
          'navigator',
          'location',
          'requestAnimationFrame',
          'setTimeout',
          'setInterval',
          'fetch',
        ].map((name) => ({ name, message: 'Pure modules must not touch the DOM or platform.' })),
      ],
    },
  },
);
