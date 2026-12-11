/**
 * tests/*.test.ts가 쓰는 node 내장 모듈의 최소 타입이에요. @types/node를 새로 넣지 않으려고 여기 둬요.
 * 테스트는 `npm test`(node --experimental-strip-types --test)로 돌고, 앱 번들에는 들어가지 않아요.
 */
declare module 'node:test' {
  export function test(name: string, fn: () => void | Promise<void>): void;
}

declare module 'node:assert/strict' {
  type Assert = {
    equal(actual: unknown, expected: unknown, message?: string): void;
    deepEqual(actual: unknown, expected: unknown, message?: string): void;
    ok(value: unknown, message?: string): asserts value;
  };
  const assert: Assert;
  export default assert;
}

declare module 'node:fs' {
  export function readFileSync(path: string, encoding: 'utf8'): string;
}
