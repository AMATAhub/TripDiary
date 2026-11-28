import { defineConfig } from '@playwright/test';
import base from './playwright.config';

/**
 * 클라우드 빌드 E2E (npm run e2e:cloud). 가짜 Supabase 주소·공개 키를 넣어 빌드하고, 서버 응답은 spec이 page.route로 모두 흉내 내요
 * (tests/e2e/cloud-mock.ts). 실제 프로젝트에는 요청하지 않아요 — example-test.supabase.co는 실제로 열리지 않는 주소예요.
 * 포트·빌드 폴더는 로컬 전용 빌드와 겹치지 않게 E2E_PORT + 100을 써요(기본 4273). 예: E2E_PORT=4701 → 4801, .e2e/cloud-4801
 */
const PORT = Number(process.env.E2E_CLOUD_PORT ?? Number(process.env.E2E_PORT ?? 4173) + 100);
const OUT_DIR = `.e2e/cloud-${PORT}`;
const ENV = 'VITE_SUPABASE_URL=https://example-test.supabase.co VITE_SUPABASE_ANON_KEY=sb_publishable_e2e_dummy_key';

export default defineConfig({
  ...base,
  testMatch: '**/*.cloud.spec.ts',
  testIgnore: [],
  outputDir: `test-results/cloud-${PORT}`,
  // 멈춘 실행은 이름을 남기며 실패해요 (기본 설정과 같은 한도, E2E_GLOBAL_TIMEOUT_MIN으로 바꿔요)
  globalTimeout: Number(process.env.E2E_GLOBAL_TIMEOUT_MIN ?? 50) * 60_000,
  use: { ...base.use, baseURL: `http://localhost:${PORT}` },
  webServer: {
    command: `${ENV} npm run build -- --outDir ${OUT_DIR} --emptyOutDir && npx vite preview --outDir ${OUT_DIR} --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 240_000,
  },
});
