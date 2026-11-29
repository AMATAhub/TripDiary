/**
 * 앱 껍데기 v1: 운영 웹(https://tripdiary-ashy.vercel.app)을 WebView로 띄워요(docs/PLATFORMS.md §1).
 * - 안전 영역은 여기서 네이티브 여백으로 처리해요. WebView가 상태바·내비게이션 바와 겹치지 않으니
 *   웹의 env(safe-area-inset-*)는 0이 돼서 여백이 두 번 들어가지 않아요
 *   (Android WebView M136+는 겹칠 때만 값을 줘요, iOS는 contentInsetAdjustmentBehavior="never").
 * - 이동 규칙은 navigation.ts의 순수 함수 하나가 정해요.
 * - WebView 저장소는 기본값 그대로(영구) 써요. incognito·캐시 지우기를 쓰지 않아요.
 * - 새 WebView↔앱 연결 메시지는 v1에 없어요.
 */
import * as SystemUI from 'expo-system-ui';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, KeyboardAvoidingView, Linking, Platform, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { WebViewNavigation } from 'react-native-webview';
import type { ShouldStartLoadRequest, WebViewErrorEvent, WebViewHttpErrorEvent, WebViewOpenWindowEvent } from 'react-native-webview/lib/WebViewTypes';

import { AppWebView, type AppWebViewHandle } from './AppWebView';
import { Button } from './Button';
import { copy } from './copy';
import { classifyLoadError, isServerError } from './loadError';
import { decideNavigation, type NavigationDecision } from './navigation';
import { PhotoPermissionSheets, usePhotoPermissionPrompt } from './photoPermission';
import { StatusScreen } from './StatusScreen';
import { Sheet } from './Sheet';
import { usePalette } from './theme';
import { resolveWebUrl } from './webUrl';

/** EXPO_PUBLIC_WEB_URL은 빌드할 때 번들에 들어가요(내부 빌드 전용). 없거나 https가 아니면 운영 주소예요. */
const target = resolveWebUrl(process.env.EXPO_PUBLIC_WEB_URL);

type Status = 'loading' | 'ready' | 'offline' | 'error';

/** Android는 실패해도 onLoad가 먼저 오고 onError가 뒤따라요. 그 사이 웹 오류 화면이 비치지 않게 잠깐 기다려요. */
const READY_SETTLE_MS = 150;
/** 렌더러가 죽은 뒤 다시 연 화면이 이만큼 버티면, 다음에 죽을 때도 한 번 더 저절로 다시 열어요. */
const CRASH_STABLE_MS = 15000;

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
  const [googleNotice, setGoogleNotice] = useState(false);
  const canGoBack = useRef(false);
  const currentUrl = useRef(target.url);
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

  const onNavigationStateChange = (nav: WebViewNavigation) => {
    canGoBack.current = nav.canGoBack;
    if (nav.url) currentUrl.current = nav.url;
  };

  const act = (decision: NavigationDecision): boolean => {
    switch (decision.action) {
      case 'allow':
        return true;
      case 'loadInApp':
        // 같은 웹의 새 창 요청은 지금 화면에서 열어요(시스템 브라우저는 저장소가 달라 기록이 안 보여요)
        webRef.current?.injectJavaScript(`window.location.assign(${JSON.stringify(decision.url)});true;`);
        return false;
      case 'openBrowser':
      case 'openSystem':
        Linking.openURL(decision.url).catch(() => {
          /* 열 앱이 없으면 조용히 넘어가요 */
        });
        return false;
      case 'googleNotice':
        setGoogleNotice(true);
        return false;
      case 'block':
        return false;
    }
  };

  const onShouldStartLoadWithRequest = (request: ShouldStartLoadRequest) =>
    act(decideNavigation({ url: request.url, appHost: target.host, isTopFrame: request.isTopFrame }));

  const onOpenWindow = (event: WebViewOpenWindowEvent) => {
    act(decideNavigation({ url: event.nativeEvent.targetUrl, appHost: target.host, newWindow: true }));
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
      <SafeAreaView style={[styles.root, { backgroundColor: palette.background }]} edges={['top', 'right', 'bottom', 'left']}>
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
                  onNavigationStateChange={onNavigationStateChange}
                  onLoad={onLoad}
                  onError={onError}
                  onHttpError={onHttpError}
                  onRenderProcessGone={onRendererGone}
                  onContentProcessDidTerminate={onRendererGone}
                  contentInsetAdjustmentBehavior="never"
                  automaticallyAdjustContentInsets={false}
                  allowsBackForwardNavigationGestures
                  webviewDebuggingEnabled={__DEV__}
                />
              </View>
            ) : null}
            {cover ? <StatusScreen status={cover} palette={palette} previewHost={previewHost} onRetry={retry} /> : null}
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
      <PhotoPermissionSheets {...photo} palette={palette} />
      <Sheet visible={googleNotice} title={copy.google.title} body={copy.google.body} palette={palette} onDismiss={() => setGoogleNotice(false)}>
        <Button label={copy.google.ok} onPress={() => setGoogleNotice(false)} palette={palette} />
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});
