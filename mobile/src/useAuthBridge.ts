/**
 * WebView↔앱 로그인 연결 v1 (앱 쪽 실행부). 규칙은 authBridge.ts의 순수 함수가 정하고, 여기서는 Expo 기능만 불러요.
 * - auth.openExternal_v1: 시스템 인증 창(expo-web-browser openAuthSessionAsync)으로 Supabase 로그인 주소를 열고,
 *   <authRedirect>?code= 로 돌아오면 이 WebView에 https://<앱 host>/auth?code=…&from=app 을 열어요(웹 SDK가 PKCE로 세션 교환).
 * - auth.appleNative_v1 (iOS만): Apple 로그인 창 → idToken을 웹에 돌려줘요(웹이 nonce와 함께 signInWithIdToken).
 *   withCode면 authorizationCode도 돌려줘요(회원탈퇴 때 웹이 서버 /api/apple-revoke에 넘겨 Apple 연결을 끊어요).
 * - Android가 인증 중 앱 프로세스를 정리해 복귀 주소로 다시 열린 경우(콜드 스타트)도 Linking.getInitialURL로 같은 화면을 열어요.
 * - 복귀 주소는 이 앱이 시작한 로그인일 때만 받아요(authBridge.ts shouldAcceptAuthRedirect): 인증 창이 열려 있거나 막 닫혔을 때,
 *   또는 콜드 스타트면 기기에 남긴 시작 시각(flags.ts authStartedAt)이 10분 안일 때. 다른 앱·웹이 보낸 링크는 무시해요.
 * 한 번에 한 건만 처리해요(두 번째는 busy). code·idToken은 기록하지 않아요.
 */
import * as AppleAuthentication from 'expo-apple-authentication';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { Platform } from 'react-native';
import type { WebViewMessageEvent } from 'react-native-webview';

import {
  APPLE_NATIVE,
  type AppPlatform,
  type AuthRedirect,
  type AuthReply,
  OPEN_EXTERNAL,
  appInfoFor,
  appInfoScript,
  appleReply,
  authPageUrl,
  authRedirectForSchemes,
  failReply,
  isAppPageUrl,
  parseAuthRedirect,
  parseBridgeMessage,
  replyScript,
  sessionOutcome,
  shouldAcceptAuthRedirect,
  validateAuthorizeUrl,
} from './authBridge';
import { readFlags, writeFlags } from './flags';

const platform: AppPlatform | null = Platform.OS === 'ios' || Platform.OS === 'android' ? Platform.OS : null;

function readAuthRedirect(): string | null {
  try {
    return authRedirectForSchemes(Linking.collectManifestSchemes());
  } catch {
    return null;
  }
}

/** 이 빌드의 로그인 복귀 주소(tripdiary://auth 또는 tripdiary-test://auth). 모르면 연결 기능을 알리지 않아요. */
const authRedirect = readAuthRedirect();

/** 이미 처리한 복귀 주소(같은 code를 두 번 열지 않게). Android는 인증 창 결과와 url 이벤트가 둘 다 와요. */
const handledRedirects = new Set<string>();
const HANDLED_MAX = 16;

function claimRedirect(url: string): boolean {
  if (handledRedirects.has(url)) return false;
  if (handledRedirects.size >= HANDLED_MAX) handledRedirects.clear();
  handledRedirects.add(url);
  return true;
}

type Options = {
  /** 앱이 띄운 웹 host */
  appHost: string;
  /** 응답 코드를 지금 WebView에 넣어요 */
  inject: (script: string) => void;
  /** 이 WebView에 로그인 마무리 화면(https://<앱 host>/auth?…)을 열어요 */
  openAuthPage: (url: string) => void;
  /** 로그인 말고 다른 연결이 웹에 알릴 기능 이름(예: 사진 photos.pick_v1). 바뀌지 않는 배열을 줘요. */
  extraCapabilities?: readonly string[];
};

export type AuthBridge = {
  /** injectedJavaScriptBeforeContentLoaded·injectedJavaScript에 넣을 코드. 연결이 없으면 undefined. */
  injectedScript: string | undefined;
  onMessage: ((event: WebViewMessageEvent) => void) | undefined;
};

export function useAuthBridge({ appHost, inject, openAuthPage, extraCapabilities }: Options): AuthBridge {
  const busy = useRef(false);
  /** 이 앱이 연 시스템 인증 창이 열려 있는지, 마지막으로 닫힌 시각(ms) */
  const external = useRef<{ inFlight: boolean; endedAt: number | null }>({ inFlight: false, endedAt: null });
  // 최신 함수를 ref로 들고 있어요(이벤트 구독을 다시 만들지 않게)
  const latest = useRef({ appHost, inject, openAuthPage });
  latest.current = { appHost, inject, openAuthPage };

  const injectedScript = useMemo(
    () => (platform && authRedirect ? appInfoScript(appInfoFor(platform, authRedirect, extraCapabilities), appHost) : undefined),
    [appHost, extraCapabilities],
  );

  const reply = useCallback((message: AuthReply) => {
    latest.current.inject(replyScript(message, latest.current.appHost));
  }, []);

  /** 복귀 주소 결과를 화면으로 열어요. 같은 주소는 한 번만. */
  const finish = useCallback((rawUrl: string, redirect: AuthRedirect) => {
    if (!claimRedirect(rawUrl)) return;
    latest.current.openAuthPage(authPageUrl(latest.current.appHost, redirect));
  }, []);

  // 콜드 스타트(앱이 복귀 주소로 처음 열림)와 실행 중 복귀 주소
  useEffect(() => {
    if (!authRedirect) return;
    const redirectTo = authRedirect;
    let active = true;
    Linking.getInitialURL()
      .then((url) => {
        if (!active || !url) return;
        const redirect = parseAuthRedirect(url, redirectTo);
        if (!redirect) return;
        const accepted = shouldAcceptAuthRedirect({ source: 'initial', inFlight: false, startedAt: readFlags().authStartedAt, now: Date.now() });
        // 받든 안 받든 한 번만 봐요: 시작 기록과 처음 주소를 비워 다시 시작해도 같은 code를 또 쓰지 않게 해요
        writeFlags({ authStartedAt: undefined });
        try {
          Linking.clearInitialURL();
        } catch {
          /* 비우지 못해도 같은 실행 안에서는 handledRedirects가 막아요 */
        }
        if (accepted) finish(url, redirect);
      })
      .catch(() => {
        /* 처음 주소를 못 읽으면 넘어가요 */
      });
    const subscription = Linking.addEventListener('url', (event) => {
      const url = event.url;
      const redirect = url ? parseAuthRedirect(url, redirectTo) : null;
      if (!redirect) return;
      const { inFlight, endedAt } = external.current;
      if (!shouldAcceptAuthRedirect({ source: 'event', inFlight, endedAt, now: Date.now() })) return;
      finish(url, redirect);
    });
    return () => {
      active = false;
      subscription.remove();
    };
  }, [finish]);

  const openExternal = useCallback(
    async (id: string, url: string) => {
      if (!platform || !authRedirect) return reply(failReply(id, 'invalid'));
      if (!validateAuthorizeUrl(url, authRedirect, platform)) return reply(failReply(id, 'invalid'));
      if (busy.current) return reply(failReply(id, 'busy'));
      busy.current = true;
      external.current = { inFlight: true, endedAt: null };
      // 인증 중 Android가 앱을 정리해도 다시 열릴 때 이 앱이 시작한 로그인인지 알 수 있게 시작 시각을 남겨요
      writeFlags({ authStartedAt: Date.now() });
      let result: unknown;
      try {
        result = await WebBrowser.openAuthSessionAsync(url, authRedirect);
      } catch {
        result = null;
      } finally {
        busy.current = false;
        external.current = { inFlight: false, endedAt: Date.now() };
        writeFlags({ authStartedAt: undefined });
      }
      const outcome = sessionOutcome(id, result, authRedirect);
      reply(outcome.reply);
      if (outcome.load) {
        const raw = (result as { url: string }).url;
        finish(raw, outcome.load);
      }
    },
    [finish, reply],
  );

  const appleNative = useCallback(
    async (id: string, hashedNonce: string, withCode: boolean) => {
      if (platform !== 'ios') return reply(failReply(id, 'invalid'));
      if (busy.current) return reply(failReply(id, 'busy'));
      busy.current = true;
      try {
        const credential = await AppleAuthentication.signInAsync({
          requestedScopes: [AppleAuthentication.AppleAuthenticationScope.FULL_NAME, AppleAuthentication.AppleAuthenticationScope.EMAIL],
          nonce: hashedNonce,
        });
        if (!credential.identityToken) {
          reply(failReply(id, 'error'));
          return;
        }
        reply(
          appleReply(
            id,
            {
              identityToken: credential.identityToken,
              givenName: credential.fullName?.givenName,
              familyName: credential.fullName?.familyName,
              authorizationCode: credential.authorizationCode,
            },
            { withCode },
          ),
        );
      } catch (error) {
        const code = typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined;
        reply(failReply(id, code === 'ERR_REQUEST_CANCELED' ? 'cancel' : 'error'));
      } finally {
        busy.current = false;
      }
    },
    [reply],
  );

  const onMessage = useCallback(
    (event: WebViewMessageEvent) => {
      if (!platform) return;
      // 앱 host 화면이 보낸 것만 받아요(다른 사이트·iframe은 무시)
      if (!isAppPageUrl(event.nativeEvent.url, latest.current.appHost)) return;
      const message = parseBridgeMessage(event.nativeEvent.data, platform);
      if (!message) return;
      switch (message.type) {
        case OPEN_EXTERNAL:
          void openExternal(message.id, message.url);
          return;
        case APPLE_NATIVE:
          void appleNative(message.id, message.hashedNonce, message.withCode === true);
          return;
        case 'invalid':
          reply(failReply(message.id, 'invalid'));
          return;
      }
    },
    [appleNative, openExternal, reply],
  );

  return { injectedScript, onMessage: injectedScript ? onMessage : undefined };
}
