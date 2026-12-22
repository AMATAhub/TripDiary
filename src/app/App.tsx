import { Suspense, lazy, useEffect, useLayoutEffect, useState } from 'react';
import { BrowserRouter } from 'react-router';
import { StoreProvider, usePreferences, useStore } from '@/data/hooks';
import type { AppStore, StoreNotice } from '@/data/store';
import { isCloudConfigured } from '@/data/supabase/config';
import { getFaults, subscribeFaults } from '@/debug/faults';
import { hasCapability } from '@/platform/native/bridge';
import { OfflineHost } from '@/features/offline/lazy';
import { useThemeChoice } from '@/features/profile/theme';
import { applyTheme, subscribeSystemDark } from '@/features/profile/themeSession';
import { ToastProvider, useToast } from '@/ui';
import { DEFAULT_DISPLAY_FONT, scheduleFontStylesheets, switchDisplayFont } from './fonts';
import { openPriorityGateWhenSettled } from './idle';
import { DEFAULT_TEXT_SIZE, applyTextSize } from './textSize';
import { AppRoutes } from './routes';

const DebugPanel = lazy(() => import('@/debug/DebugPanel'));
/** 홈 화면 위젯 시간표 보내기: 위젯 기능을 알리는 앱 안에서만 불러요(브라우저 첫 번들에 넣지 않아요) */
const WidgetSync = lazy(() => import('@/features/widget/WidgetSync'));

const DEBUG_KEY = 'ttotteona:debug';

function debugEnabled(): boolean {
  try {
    const param = new URLSearchParams(window.location.search).get('debug');
    if (param === '1') sessionStorage.setItem(DEBUG_KEY, '1');
    if (param === '0') sessionStorage.removeItem(DEBUG_KEY);
    return sessionStorage.getItem(DEBUG_KEY) === '1';
  } catch {
    return false;
  }
}

/** 디스플레이 서체 선택(preferences.displayFont)을 <html>과 서체 CSS에 반영해요. 첫 화면은 boot.ts가 이 기기에 적어 둔 값으로 이미 맞춰 둬서 보통 아무것도 안 해요. */
function DisplayFontSync() {
  const font = usePreferences().displayFont ?? DEFAULT_DISPLAY_FONT;
  useEffect(() => {
    if (document.documentElement.dataset.displayFont !== font) switchDisplayFont(font);
  }, [font]);
  return null;
}

/** 글자 크기 선택(preferences.textSize)을 <html data-text-size>에 반영해요. 첫 화면은 boot.ts가 이 기기에 적어 둔 값으로 맞춰 둬요. */
function TextSizeSync() {
  const size = usePreferences().textSize ?? DEFAULT_TEXT_SIZE;
  useEffect(() => {
    applyTextSize(size);
  }, [size]);
  return null;
}

/** 테마(라이트·다크·기기 설정)와 유리 효과 스위치를 <html>에 반영해요. 손님은 방문마다 기기 설정에서 시작해요(profile/theme.ts). */
function ThemeSync() {
  const theme = useThemeChoice();
  useEffect(() => {
    applyTheme(theme);
    if (theme !== 'system') return;
    return subscribeSystemDark(() => applyTheme('system'));
  }, [theme]);

  useEffect(() => {
    const apply = () => {
      if (getFaults().noGlass) document.documentElement.dataset.glass = 'off';
      else delete document.documentElement.dataset.glass;
    };
    apply();
    return subscribeFaults(apply);
  }, []);
  return null;
}

/** 저장 실패·용량 초과·탭 충돌을 토스트로 알려요. */
function StoreNotices() {
  const store = useStore();
  const toast = useToast();
  useEffect(() => {
    const show = (notice: StoreNotice) => {
      if (notice.kind === 'synced-from-tab') toast.show({ message: notice.message, durationMs: 6000 });
      else toast.error(notice.message);
    };
    store.startupNotices.splice(0).forEach(show);
    return store.onNotice(show);
  }, [store, toast]);
  // 클라우드 동기화: 환경변수가 없거나 사용자가 켜지 않았으면 아무 일도 하지 않아요.
  // 동기화 코드(인증·병합 규칙)는 첫 화면에 필요 없어서 따로 불러와요. 설정이 없는 빌드는 아예 받지 않아요.
  useEffect(() => {
    if (!isCloudConfigured()) return;
    let stop: (() => void) | null = null;
    let cancelled = false;
    void import('@/data/supabase/sync').then(({ startCloudSync }) => {
      if (!cancelled) stop = startCloudSync(store);
    });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [store]);
  return null;
}

export function App({ store }: { store: AppStore }) {
  const [debug] = useState(debugEnabled);
  const [widget] = useState(() => hasCapability('widget.snapshot_v1'));
  // 서체 CSS(index.html이 preload로 받아 둔 것)는 첫 화면이 DOM에 들어간 뒤, 칠하기 전에 정해요 (src/app/fonts.ts).
  useLayoutEffect(() => scheduleFontStylesheets(), []);
  // 화면 밖·덜 중요한 사진(lazy Cover)과 배경 사진은 첫 화면 사진을 칠한 뒤에 받아요 (./idle.ts).
  useLayoutEffect(() => openPriorityGateWhenSettled(), []);
  return (
    <StoreProvider store={store}>
      <BrowserRouter>
        {/* 토스트는 라우터 안: 화면(경로)을 옮기면 일반 토스트를 걷으려고 useLocation을 써요. StoreNotices보다 바깥이어야 해요. */}
        <ToastProvider>
          <ThemeSync />
          <DisplayFontSync />
          <TextSizeSync />
          <StoreNotices />
          <Suspense fallback={null}>
            <OfflineHost />
          </Suspense>
          <AppRoutes />
          {widget ? (
            <Suspense fallback={null}>
              <WidgetSync />
            </Suspense>
          ) : null}
          {debug ? (
            <Suspense fallback={null}>
              <DebugPanel />
            </Suspense>
          ) : null}
        </ToastProvider>
      </BrowserRouter>
    </StoreProvider>
  );
}
