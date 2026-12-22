import { defineConfig, devices } from '@playwright/test';

// 여러 작업자가 동시에 E2E를 돌릴 때는 E2E_PORT를 다르게 주면 빌드 폴더와 서버가 겹치지 않아요.
// 예: E2E_PORT=4201 npx playwright test
const PORT = Number(process.env.E2E_PORT ?? 4173);
const OUT_DIR = PORT === 4173 ? 'dist' : `.e2e/${PORT}`;
// 실행 전체 시간 한도: 멈춘 실행이 끝없이 매달리지 않고, 끝나지 못한 테스트 이름을 남기며 실패해요. 더 길게: E2E_GLOBAL_TIMEOUT_MIN=80
const GLOBAL_TIMEOUT_MIN = Number(process.env.E2E_GLOBAL_TIMEOUT_MIN ?? 50);

export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: '**/*.spec.ts',
  // 클라우드 빌드 전용 spec은 playwright.cloud.config.ts(npm run e2e:cloud)가 따로 돌려요. 이 설정의 빌드는 환경변수 없는 로컬 전용이에요.
  testIgnore: '**/*.cloud.spec.ts',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: [['list']],
  outputDir: `test-results/${PORT}`,
  timeout: 30_000,
  globalTimeout: GLOBAL_TIMEOUT_MIN * 60_000,
  expect: { timeout: 7_000 },
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'off',
    locale: 'ko-KR',
    // 서비스 워커가 켜지면 page.route가 못 보는 요청이 생겨요. "인터넷 없이 열기"를 보는 spec만 'allow'로 켜요(offline.spec.ts).
    serviceWorkers: 'block',
  },
  webServer: {
    command: `npm run build -- --outDir ${OUT_DIR} --emptyOutDir && npx vite preview --outDir ${OUT_DIR} --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 240_000,
  },
  projects: [
    {
      // 기기 시간대를 여행지(도쿄·파리 등)와 한국에서 모두 떼어 놓아요.
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 }, timezoneId: 'America/New_York' },
    },
    {
      name: 'mobile',
      use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, timezoneId: 'Asia/Seoul' },
    },
  ],
});
