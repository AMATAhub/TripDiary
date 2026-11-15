import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';

export default tseslint.config(
  { ignores: ['dist', 'legacy', 'node_modules', 'coverage', 'public'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    // 성능 측정 스크립트는 Node에서 돌아요.
    files: ['tests/perf/**/*.mjs'],
    languageOptions: {
      globals: Object.fromEntries(
        ['process', 'console', 'URL', 'Buffer', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'fetch', 'window', 'document', 'requestAnimationFrame', 'cancelAnimationFrame', 'innerHeight', 'innerWidth', 'navigator', 'location'].map((name) => [name, 'readonly']),
      ),
    },
  },
  {
    files: ['**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      'no-restricted-syntax': [
        'error',
        { selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']", message: 'dangerouslySetInnerHTML 금지 (PRD 보안 기본)' },
        { selector: "AssignmentExpression[left.property.name='innerHTML']", message: 'innerHTML 금지 (PRD 보안 기본)' },
      ],
    },
  },
  {
    // 브라우저 테스트에서 '몇 초 기다리기'는 기계가 느리면 깨져요. 조건을 기다려요(expect, expect.poll, waitForFunction).
    files: ['tests/e2e/**/*.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        { selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']", message: 'dangerouslySetInnerHTML 금지 (PRD 보안 기본)' },
        { selector: "AssignmentExpression[left.property.name='innerHTML']", message: 'innerHTML 금지 (PRD 보안 기본)' },
        { selector: "CallExpression[callee.property.name='waitForTimeout']", message: '고정 시간 기다리기 금지: expect(...)/expect.poll/page.waitForFunction으로 조건을 기다려요 (docs/PROCESS.md 테스트 규칙)' },
      ],
    },
  },
);
