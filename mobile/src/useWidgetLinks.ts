/**
 * 홈 화면 위젯을 눌러 앱이 열렸을 때(`<scheme>://widget?path=…`) 그 웹 화면을 WebView에 열어요.
 * 규칙은 widgetBridge.ts의 순수 함수(parseWidgetDeepLink: 이 앱 scheme·허용 경로만)가 정해요.
 * 로그인 복귀(`<scheme>://auth`)는 useAuthBridge가 따로 봐요(서로의 주소를 건드리지 않아요).
 */
import * as Linking from 'expo-linking';
import { useEffect, useRef } from 'react';

import { parseWidgetDeepLink, widgetPageUrl } from './widgetBridge';

export function useWidgetLinks(options: { appHost: string; openPage: (url: string) => void }): void {
  const latest = useRef(options);
  latest.current = options;

  useEffect(() => {
    let schemes: string[] = [];
    try {
      schemes = Linking.collectManifestSchemes().map((scheme) => scheme.toLowerCase());
    } catch {
      return;
    }
    const open = (raw: string | null) => {
      const path = parseWidgetDeepLink(raw, schemes);
      const url = path ? widgetPageUrl(latest.current.appHost, path) : null;
      if (url) latest.current.openPage(url);
    };
    let active = true;
    // 콜드 스타트: 위젯을 눌러 앱이 처음 열림
    Linking.getInitialURL()
      .then((url) => {
        if (active) open(url);
      })
      .catch(() => {
        /* 처음 주소를 못 읽으면 첫 화면 그대로예요 */
      });
    const subscription = Linking.addEventListener('url', (event) => open(event.url));
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);
}
