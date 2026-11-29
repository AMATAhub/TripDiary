/**
 * 앱 설정의 본문은 app.json이에요. 이 파일은 GitHub Actions 테스트 빌드만 다른 앱으로 바꿔요.
 * - APP_VARIANT=test일 때만: 패키지·번들 ID를 com.amatacompany.tripdiary.test로, 이름을 "TripDiary 테스트"로.
 *   EAS로 만든 앱과 나란히 설치되고, 기기 데이터(WebView 저장소)도 따로예요.
 * - 그 밖에는 app.json을 그대로 돌려줘요(운영 ID·scheme·projectId를 건드리지 않아요).
 */
import type { ConfigContext, ExpoConfig } from 'expo/config';

const TEST_ID = 'com.amatacompany.tripdiary.test';

export default ({ config }: ConfigContext): ExpoConfig => {
  const base = config as ExpoConfig;
  if (process.env.APP_VARIANT !== 'test') return base;
  return {
    ...base,
    name: 'TripDiary 테스트',
    ios: { ...base.ios, bundleIdentifier: TEST_ID },
    android: { ...base.android, package: TEST_ID },
  };
};
