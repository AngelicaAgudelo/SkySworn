// @ts-check
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import prettier from 'eslint-config-prettier';

const SQL_METHODS =
  '/^(query|where|andWhere|orWhere|having|andHaving|orHaving|select|addSelect|orderBy|addOrderBy|groupBy|addGroupBy|innerJoin|leftJoin|innerJoinAndSelect|leftJoinAndSelect|from|onConflict)$/';

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/dist-e2e/**',
      '**/playwright-report/**',
      '**/test-results/**',
      '**/coverage/**',
      '**/node_modules/**',
      'docs/**',
      '**/*.d.ts',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{js,mjs,cjs}'],
    languageOptions: { globals: { ...globals.node } },
  },
  {
    files: ['backend/**/*.ts', 'shared/**/*.ts'],
    languageOptions: { globals: { ...globals.node, ...globals.jest } },
  },
  {
    files: ['backend/**/*.ts'],
    rules: {
      // SQL injection prevention (spec §7): values travel as parameters, never inside the SQL text.
      'no-restricted-syntax': [
        'error',
        ...['TemplateLiteral[expressions.length>0]', "BinaryExpression[operator='+']"].map(
          (argument) => ({
            selector: `CallExpression[callee.property.name=${SQL_METHODS}] > ${argument}`,
            message: 'SQL built from values: use parameters (spec §7).',
          }),
        ),
      ],
    },
  },
  {
    files: ['frontend/**/*.{ts,tsx}'],
    languageOptions: { globals: { ...globals.browser } },
    plugins: { 'react-hooks': reactHooks, 'react-refresh': reactRefresh },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
      // XSS prevention (spec §7): no unescaped HTML injection.
      'no-restricted-syntax': [
        'error',
        {
          selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']",
          message: 'dangerouslySetInnerHTML is forbidden: XSS prevention (spec §7).',
        },
      ],
    },
  },
  {
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  prettier,
);
