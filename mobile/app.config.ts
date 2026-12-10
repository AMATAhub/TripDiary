/**
 * 앱 설정의 본문은 app.json이에요. 이 파일은 APP_VARIANT가 있을 때만 다른 앱으로 바꿔요.
 * - APP_VARIANT=test (GitHub Actions 테스트 APK): 패키지·번들 ID com.amatacompany.tripdiary.test, 이름 "TripDiary 테스트".
 * - APP_VARIANT=development (EAS development 프로필, mobile/eas.json): 패키지·번들 ID com.amatacompany.tripdiary.dev,
 *   이름 "TripDiary 개발". 스토어에 올린 운영 앱(com.amatacompany.tripdiary)과 나란히 설치돼요.
 * - 두 변형 모두 scheme은 tripdiary-test예요(로그인 복귀 주소 tripdiary-test://auth — 운영 앱의 tripdiary://auth와 겹치지 않게).
 *   웹(NATIVE_AUTH_REDIRECTS)과 Supabase Redirect URL에 이미 있는 주소라서 웹·서버는 그대로예요.
 *   테스트 앱과 개발 앱을 한 폰에 같이 깔면 로그인 복귀 때 어느 앱으로 열지 물을 수 있어요.
 * - 그 밖에는 app.json을 그대로 돌려줘요(운영 ID·scheme·projectId를 건드리지 않아요).
 */
import type { ConfigContext, ExpoConfig } from 'expo/config';

/** src/authBridge.ts의 TEST_SCHEME과 같아요 */
const TEST_SCHEME = 'tripdiary-test';

const VARIANTS: Record<string, { id: string; name: string }> = {
  test: { id: 'com.amatacompany.tripdiary.test', name: 'TripDiary 테스트' },
  development: { id: 'com.amatacompany.tripdiary.dev', name: 'TripDiary 개발' },
};

export default ({ config }: ConfigContext): ExpoConfig => {
  const base = config as ExpoConfig;
  const variant = VARIANTS[process.env.APP_VARIANT ?? ''];
  if (!variant) return base;
  return {
    ...base,
    name: variant.name,
    scheme: TEST_SCHEME,
    ios: { ...base.ios, bundleIdentifier: variant.id },
    android: { ...base.android, package: variant.id },
  };
};
