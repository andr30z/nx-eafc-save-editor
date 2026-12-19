import stylistic from '@stylistic/eslint-plugin';
import parser from '@typescript-eslint/parser';

export default [
  {
    files: ['src/**/*.{ts,tsx}', 'test/**/*.mjs'],
    languageOptions: { parser },
    plugins: { '@stylistic': stylistic },
    rules: {
      '@stylistic/padding-line-between-statements': [
        'error',
        { blankLine: 'always', prev: 'import', next: '*' },
        { blankLine: 'any', prev: 'import', next: 'import' },
        { blankLine: 'always', prev: '*', next: ['export', 'function', 'for', 'while', 'switch', 'try'] },
        { blankLine: 'always', prev: 'block-like', next: '*' },
      ],
    },
  },
];
