/**
 * 앱 껍데기 v1: 운영 웹(https://tripdiary-ashy.vercel.app)을 WebView로 띄워요(docs/PLATFORMS.md §1).
 * - 안전 영역: 위·왼쪽·오른쪽은 네이티브 여백으로 처리해요(WebView가 상태바와 겹치지 않아 웹의 env 값은 0).
 *   아래는 WebView를 화면 맨 끝까지 늘리고, 웹의 --safe-bottom을 0으로 덮어써서 하단 메뉴 버튼이 화면 아래 끝에 붙어요
 *   (아래 여백 없음, 소유자 피드백 2026-12-10. safeArea.ts). 시스템 내비게이션 바가 버튼을 가리면 여기서 다시 여백을 줘요.
 * - 이동 규칙은 navigation.ts의 순수 함수 하나가 정해요. 이미 시작된 맨 위 화면 이동은 gateTopFrame으로 한 번 더 봐요
 *   (Android는 onShouldStartLoadWithRequest의 JS 답이 늦으면 그냥 열어요).
 * - 제3자 쿠키는 꺼요(Supabase는 fetch 헤더로 로그인해서 쿠키가 필요 없어요).
 * - WebView 저장소는 기본값 그대로(영구) 써요. incognito·캐시 지우기를 쓰지 않아요.
 *   (로그인 PKCE 확인 값도 이 저장소에 있어서, 시스템 인증 창에서 돌아오면 같은 WebView에서 세션을 만들어요.)
 * - WebView↔앱 연결 메시지 v1: 로그인(useAuthBridge.ts, 규칙은 authBridge.ts), iOS 사진 고르기(usePhotoBridge.ts,
 *   규칙은 photoBridge.ts), iOS 홈 화면 위젯(useWidgetBridge.ts, 규칙은 widgetBridge.ts). 앱 host 화면에만 알려요.
 *   세 연결 모두 자기 메시지 이름만 읽고 나머지는 무시해요.
 */
import * as SystemUI from 'expo-system-ui';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, BackHandler, KeyboardAvoidingView, Linking, Platform, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { WebViewMessageEvent, WebViewNavigation } from 'react-native-webview';
import type {
  ShouldStartLoadRequest,
  WebViewErrorEvent,
  WebViewHttpErrorEvent,
  WebViewNavigationEvent,
  WebViewOpenWindowEvent,
} from 'react-native-webview/lib/WebViewTypes';

import { AppWebView, type AppWebViewHandle } from './AppWebView';
import { Button } from './Button';
import { copy } from './copy';
import { classifyLoadError, isServerError } from './loadError';
import { decideNavigation, gateTopFrame, type NavigationDecision } from './navigation';
import { PhotoPermissionSheets, usePhotoPermissionPrompt } from './photoPermission';
import { NO_BOTTOM_GAP_SCRIPT } from './safeArea';
import { StatusScreen } from './StatusScreen';
import { Sheet } from './Sheet';
import { usePalette } from './theme';
import { useAuthBridge } from './useAuthBridge';
import { useWidgetLinks } from './useWidgetLinks';
import { usePhotoBridge } from './usePhotoBridge';
import { useWidgetBridge } from './useWidgetBridge';
import { resolveWebUrl } from './webUrl';

/** EXPO_PUBLIC_WEB_URL은 빌드할 때 번들에 들어가요(내부 빌드 전용). 없거나 https가 아니면 운영 주소예요. */
const target = resolveWebUrl(process.env.EXPO_PUBLIC_WEB_URL);

type Status = 'loading' | 'ready' | 'offline' | 'error';

/** Android는 실패해도 onLoad가 먼저 오고 onError가 뒤따라요. 그 사이 웹 오류 화면이 비치지 않게 잠깐 기다려요. */
const READY_SETTLE_MS = 150;
/** 렌더러가 죽은 뒤 다시 연 화면이 이만큼 버티면, 다음에 죽을 때도 한 번 더 저절로 다시 열어요. */
const CRASH_STABLE_MS = 15000;
/** 첫 문서가 이만큼 지나도 다 열리지 않으면 오류 화면을 보여요 */
const LOAD_TIMEOUT_MS = 15000;
/** 첫 번째 문이 바깥에서 연 주소를 이만큼 기억해요(두 번째 문이 같은 주소를 또 열지 않게) */
const HANDLED_MEMORY = 8;

function normalizeUrl(url: string): string {
  try {
    return new URL(url).href;
  } catch {
    return url;
  }
}

function isAppUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && parsed.host.toLowerCase() === target.host;
  } catch {
    return false;
  }
}

export function Shell() {
  const palette = usePalette();
  const webRef = useRef<AppWebViewHandle>(null);
  const [status, setStatusState] = useState<Status>('loading');
  const statusRef = useRef<Status>('loading');
  const [mount, setMount] = useState({ key: 0, uri: target.url, alive: true });
  const [signInNotice, setSignInNotice] = useState(false);
  const canGoBack = useRef(false);
  const currentUrl = useRef(target.url);
  /** 두 번째 문이 멈춘 뒤 되돌아갈 마지막 앱 화면 */
  const lastGoodUrl = useRef(target.url);
  const handledUrls = useRef<string[]>([]);
  const stoppingUrl = useRef<string | null>(null);
  const readyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stableTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const crashStreak = useRef(0);
  const photo = usePhotoPermissionPrompt(status === 'ready');

  const setStatus = useCallback((next: Status) => {
    statusRef.current = next;
    setStatusState(next);
  }, []);

  const clearTimers = useCallback(() => {
    if (readyTimer.current) clearTimeout(readyTimer.current);
    if (stableTimer.current) clearTimeout(stableTimer.current);
    readyTimer.current = null;
    stableTimer.current = null;
  }, []);

  useEffect(() => clearTimers, [clearTimers]);

  // 첫 문서가 너무 오래 걸리면 오류 화면으로 (다시 시도로 새로 열어요)
  useEffect(() => {
    if (status !== 'loading') return;
    const timer = setTimeout(() => {
      if (statusRef.current !== 'loading') return;
      if (readyTimer.current) clearTimeout(readyTimer.current);
      readyTimer.current = null;
      setStatus('error');
    }, LOAD_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [status, mount.key, setStatus]);

  // iOS VoiceOver는 accessibilityLiveRegion을 읽지 않아서 상태가 바뀔 때 직접 알려요
  useEffect(() => {
    if (Platform.OS !== 'ios' || status === 'ready') return;
    const text = status === 'loading' ? copy.loading.title : status === 'offline' ? `${copy.offline.title} ${copy.offline.body}` : `${copy.error.title} ${copy.error.body}`;
    AccessibilityInfo.announceForAccessibility(text);
  }, [status]);

  // 화면 뒤 바탕색(키보드·회전 때 잠깐 보이는 곳)도 라이트/다크를 따라요
  useEffect(() => {
    SystemUI.setBackgroundColorAsync(palette.background).catch(() => {
      /* 바탕색을 못 바꿔도 화면은 그대로 써요 */
    });
  }, [palette.background]);

  /** WebView를 새로 만들어 다시 열어요(렌더러가 죽은 WebView는 다시 쓸 수 없어요) */
  const remount = useCallback(
    (uri: string) => {
      clearTimers();
      canGoBack.current = false;
      currentUrl.current = uri;
      setStatus('loading');
      setMount((prev) => ({ key: prev.key + 1, uri, alive: true }));
    },
    [clearTimers, setStatus],
  );

  const retryUrl = () => (isAppUrl(currentUrl.current) ? currentUrl.current : target.url);

  const retry = () => {
    crashStreak.current = 0;
    remount(retryUrl());
  };

  const fail = (next: 'offline' | 'error') => {
    if (readyTimer.current) clearTimeout(readyTimer.current);
    readyTimer.current = null;
    setStatus(next);
  };

  const onLoad = () => {
    webRef.current?.injectJavaScript(NO_BOTTOM_GAP_SCRIPT);
    if (statusRef.current !== 'loading') return;
    if (readyTimer.current) clearTimeout(readyTimer.current);
    readyTimer.current = setTimeout(() => {
      readyTimer.current = null;
      if (statusRef.current !== 'loading') return;
      setStatus('ready');
      if (stableTimer.current) clearTimeout(stableTimer.current);
      stableTimer.current = setTimeout(() => {
        crashStreak.current = 0;
      }, CRASH_STABLE_MS);
    }, READY_SETTLE_MS);
  };

  const onError = (event: WebViewErrorEvent) => {
    // 라이브러리 기본 오류 화면 대신 앱 껍데기 화면을 써요
    event.preventDefault();
    fail(classifyLoadError(event.nativeEvent));
  };

  const onHttpError = (event: WebViewHttpErrorEvent) => {
    // 첫 문서(main frame)의 응답만 와요. 404 같은 4xx는 웹이 그린 화면을 그대로 보여요.
    if (isServerError(event.nativeEvent.statusCode)) fail('error');
  };

  /** 렌더러(웹 내용 프로세스)가 죽었을 때: 한 번은 저절로 다시 열고, 곧바로 또 죽으면 오류 화면 */
  const onRendererGone = () => {
    clearTimers();
    if (crashStreak.current === 0) {
      crashStreak.current = 1;
      remount(retryUrl());
      return;
    }
    setMount((prev) => ({ ...prev, alive: false }));
    setStatus('error');
  };

  const rememberHandled = (url: string) => {
    handledUrls.current = [normalizeUrl(url), ...handledUrls.current].slice(0, HANDLED_MEMORY);
  };

  const act = (decision: NavigationDecision, sourceUrl: string): boolean => {
    switch (decision.action) {
      case 'allow':
        return true;
      case 'loadInApp':
        // 같은 웹의 새 창 요청은 지금 화면에서 열어요(시스템 브라우저는 저장소가 달라 기록이 안 보여요)
        webRef.current?.injectJavaScript(`window.location.assign(${JSON.stringify(decision.url)});true;`);
        return false;
      case 'openBrowser':
      case 'openSystem':
        rememberHandled(sourceUrl);
        Linking.openURL(decision.url).catch(() => {
          /* 열 앱이 없으면 조용히 넘어가요 */
        });
        return false;
      case 'signInNotice':
        rememberHandled(sourceUrl);
        setSignInNotice(true);
        return false;
      case 'block':
        return false;
    }
  };

  /**
   * 로그인 마무리 화면(https://<앱 host>/auth?code=…)을 이 WebView에 열어요.
   * 화면이 떠 있으면 지금 문서에서 옮기고(뒤로 가기 기록에 인증 화면을 남기지 않게 replace),
   * 아직 여는 중이거나 오류 화면이면 그 주소로 새로 열어요(콜드 스타트 포함).
   * 위젯을 눌러 연 화면은 assign으로 열어 뒤로 가기로 돌아올 수 있어요.
   */
  const openAuthPage = (url: string, history: 'replace' | 'assign' = 'replace') => {
    if (statusRef.current === 'ready' && mount.alive && webRef.current) {
      webRef.current.injectJavaScript(`window.location.${history}(${JSON.stringify(url)});true;`);
      return;
    }
    crashStreak.current = 0;
    remount(url);
  };

  // 홈 화면 위젯을 누르면 그 여행 화면을 열어요(뒤로 가기로 돌아올 수 있게 assign)
  useWidgetLinks({ appHost: target.host, openPage: (url) => openAuthPage(url, 'assign') });

  const photoBridge = usePhotoBridge({
    appHost: target.host,
    inject: (script) => webRef.current?.injectJavaScript(script),
  });

  const widgetBridge = useWidgetBridge({
    appHost: target.host,
    inject: (script) => webRef.current?.injectJavaScript(script),
  });

  // 두 배열 모두 바뀌지 않아서 앱 실행 동안 같은 배열이에요(연결 정보 코드를 다시 만들지 않게)
  const extraCapabilities = useMemo(
    () => [...photoBridge.capabilities, ...widgetBridge.capabilities],
    [photoBridge.capabilities, widgetBridge.capabilities],
  );

  const authBridge = useAuthBridge({
    appHost: target.host,
    inject: (script) => webRef.current?.injectJavaScript(script),
    openAuthPage,
    extraCapabilities,
  });

  /** 연결 정보(window.TripDiaryApp)를 넣었을 때만 메시지를 받아요 */
  const onBridgeMessage = authBridge.onMessage
    ? (event: WebViewMessageEvent) => {
        authBridge.onMessage?.(event);
        photoBridge.onMessage(event);
        widgetBridge.onMessage(event);
      }
    : undefined;

  const onShouldStartLoadWithRequest = (request: ShouldStartLoadRequest) =>
    act(decideNavigation({ url: request.url, appHost: target.host, isTopFrame: request.isTopFrame }), request.url);

  const onOpenWindow = (event: WebViewOpenWindowEvent) => {
    const url = event.nativeEvent.targetUrl;
    act(decideNavigation({ url, appHost: target.host, newWindow: true }), url);
  };

  /**
   * 두 번째 문: 이미 시작된 맨 위 화면 이동이 앱 화면이 아니면 멈추고 마지막 앱 화면으로 되돌려요.
   * 바깥에서 열 주소면 첫 번째 문과 같은 규칙으로 열되, 첫 번째 문이 이미 열었으면 다시 열지 않아요.
   * 멈췄으면 true.
   */
  const guardTopFrame = (url: string): boolean => {
    const key = normalizeUrl(url);
    const gate = gateTopFrame({ url, appHost: target.host, alreadyHandled: handledUrls.current.includes(key) });
    if (!gate.stop) {
      stoppingUrl.current = null;
      if (isAppUrl(url)) lastGoodUrl.current = url;
      return false;
    }
    if (stoppingUrl.current === key) return true;
    stoppingUrl.current = key;
    webRef.current?.stopLoading();
    if (gate.external) act(gate.external, url);
    remount(lastGoodUrl.current);
    return true;
  };

  const onLoadStart = (event: WebViewNavigationEvent) => {
    guardTopFrame(event.nativeEvent.url);
  };

  const onNavigationStateChange = (nav: WebViewNavigation) => {
    if (guardTopFrame(nav.url)) return;
    canGoBack.current = nav.canGoBack;
    if (nav.url) currentUrl.current = nav.url;
  };

  // Android 뒤로: 웹에 뒤로 갈 곳이 있으면 웹에서, 없으면 시스템 기본(앱 닫기)
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (statusRef.current === 'ready' && canGoBack.current && webRef.current) {
        webRef.current.goBack();
        return true;
      }
      return false;
    });
    return () => subscription.remove();
  }, []);

  const covered = status !== 'ready';
  const cover = status === 'ready' ? null : status;
  const previewHost = target.isPreview ? target.host : undefined;

  return (
    <View style={[styles.root, { backgroundColor: palette.background }]}>
      <StatusBar style={palette.statusBar} />
      <SafeAreaView style={[styles.root, { backgroundColor: palette.background }]} edges={['top', 'right', 'left']}>
        {/* Expo 앱은 edge-to-edge라 Android 창이 키보드에 맞춰 줄지 않아요. WebView를 키보드 위까지 줄여요. */}
        <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'android' ? 'padding' : undefined}>
          <View style={styles.root}>
            {mount.alive ? (
              <View
                style={styles.root}
                importantForAccessibility={covered ? 'no-hide-descendants' : 'auto'}
                accessibilityElementsHidden={covered}
              >
                <AppWebView
                  key={mount.key}
                  ref={webRef}
                  source={{ uri: mount.uri }}
                  style={[styles.root, { backgroundColor: palette.background }]}
                  containerStyle={{ backgroundColor: palette.background }}
                  // 모든 주소를 아래 규칙 함수로 보내요(기본값이면 http(s)가 아닌 주소를 라이브러리가 먼저 열어 버려요)
                  originWhitelist={['*']}
                  onShouldStartLoadWithRequest={onShouldStartLoadWithRequest}
                  onOpenWindow={onOpenWindow}
                  onLoadStart={onLoadStart}
                  onNavigationStateChange={onNavigationStateChange}
                  onLoad={onLoad}
                  onError={onError}
                  onHttpError={onHttpError}
                  injectedJavaScriptBeforeContentLoaded={authBridge.injectedScript}
                  // Android는 문서 시작 전 코드가 첫 화면에서 늦을 수 있어서 다 열린 뒤 한 번 더 넣어요(이미 있으면 그대로)
                  injectedJavaScript={authBridge.injectedScript}
                  onMessage={onBridgeMessage}
                  onRenderProcessGone={onRendererGone}
                  onContentProcessDidTerminate={onRendererGone}
                  contentInsetAdjustmentBehavior="never"
                  automaticallyAdjustContentInsets={false}
                  allowsBackForwardNavigationGestures
                  thirdPartyCookiesEnabled={false}
                  webviewDebuggingEnabled={__DEV__}
                />
              </View>
            ) : null}
            {cover ? <StatusScreen status={cover} palette={palette} previewHost={previewHost} onRetry={retry} /> : null}
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
      <PhotoPermissionSheets {...photo} palette={palette} />
      <Sheet visible={signInNotice} title={copy.signInNotice.title} body={copy.signInNotice.body} palette={palette} onDismiss={() => setSignInNotice(false)}>
        <Button label={copy.signInNotice.ok} onPress={() => setSignInNotice(false)} palette={palette} />
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});
