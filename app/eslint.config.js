import tseslint from 'typescript-eslint';
export default tseslint.config(
  { ignores: ['node_modules/**', 'src/core/sync/generated/**', 'drizzle/**', '.expo/**', 'android/**', 'ios/**'] },
  ...tseslint.configs.recommended,
  { files:['**/*.cjs','index.js'],rules:{'@typescript-eslint/no-require-imports':'off'} },
  { rules: { '@typescript-eslint/no-explicit-any': 'error', 'no-eval': 'error', 'no-implied-eval': 'error', 'no-new-func': 'error' } },
);
