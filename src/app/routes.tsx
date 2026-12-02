import { type ComponentType, Suspense, lazy, useState } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router';
import { EmptyState, LinkButton, Skeleton } from '@/ui';
import { ErrorBoundary } from './ErrorBoundary';
import { type RouteFeature, featureForPath, legacySettingsRedirect } from './routeTable';
import { Shell } from './Shell';

// 화면별 코드 분할: 각 기능 폴더의 index.tsx가 기본 내보내기로 화면을 내놓아요.
type PageModule = { default: ComponentType };

/**
 * 브라우저는 받지 못한 모듈 주소를 기억해서(탭을 새로 고치기 전까지) 같은 import()를 다시 해도 계속 실패할 수 있어요.
 * 그래서 오류 화면에서 "다시 시도"했는데도 또 실패하고 지금 연결돼 있으면, 같은 주소로 한 번만 새로 고쳐요.
 * (기록은 이 기기에 저장돼 있고, 화면을 떠날 때 쓰던 글도 저장돼요. 30초 안에 또 새로 고치지는 않아요.)
 */
const RELOAD_KEY = 'ttotteona:route-reload';
function reloadOnce(): boolean {
  try {
    const last = Number(sessionStorage.getItem(RELOAD_KEY) ?? 0);
    if (Date.now() - last < 30_000) return false;
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
  } catch {
    return false;
  }
  window.location.reload();
  return true;
}

/** 화면 코드를 받아요. 오류 화면의 "다시 시도" 뒤(afterFailure)에도 실패하면 위 규칙대로 새로 고쳐요. */
async function loadWithRetry(load: () => Promise<PageModule>, afterFailure: boolean): Promise<PageModule> {
  try {
    return await load();
  } catch (error) {
    // 받다 만 CSS 링크는 치워서 다음에 다시 받게 해요.
    for (const link of document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"][href*="/assets/"]')) {
      if (!link.sheet) link.remove();
    }
    if (afterFailure && navigator.onLine && reloadOnce()) return new Promise<PageModule>(() => undefined);
    throw error;
  }
}

const resetters = new Set<() => void>();

/** 받지 못한 화면 코드를 다음에 다시 받게 해요 (오류 화면의 "다시 시도"·다른 화면으로 이동할 때 불러요). */
export function resetFailedRoutes(): void {
  resetters.forEach((reset) => reset());
}

/**
 * React.lazy와 같지만, 이미 받아 둔 화면이면 처음부터 바로 그려요.
 * React.lazy는 모듈이 이미 있어도 첫 렌더에서 한 번 멈추고(fallback을 커밋) 내용 공개를 최대 300ms 늦춰요 —
 * 첫 화면 사진(LCP)이 그만큼 늦게 그려졌어요. main.tsx가 첫 화면 코드를 저장소와 같이 받아 두고 렌더해요.
 * 받기에 실패하면 React.lazy가 실패를 기억하므로, 오류 화면에서 다시 시도할 때 lazy를 새로 만들어요.
 */
function lazyRoute(load: () => Promise<PageModule>) {
  let ready: ComponentType | null = null;
  let failed = false;
  let afterFailure = false;
  const preload = () =>
    loadWithRetry(load, afterFailure).then(
      (module) => {
        ready = module.default;
        failed = false;
        afterFailure = false;
        return module;
      },
      (error: unknown) => {
        failed = true;
        throw error;
      },
    );
  let current = lazy(preload);
  resetters.add(() => {
    if (!failed) return;
    failed = false;
    afterFailure = true;
    current = lazy(preload);
  });
  function RoutePage() {
    // 마운트할 때 한 번 고르고 바꾸지 않아요(나중에 바꾸면 화면이 다시 마운트돼요).
    const [Page] = useState<ComponentType>(() => ready ?? current);
    return <Page />;
  }
  return { Page: RoutePage, preload };
}

const home = lazyRoute(() => import('@/features/home'));
const trips = lazyRoute(() => import('@/features/trips'));
const tripEditor = lazyRoute(() => import('@/features/trip-editor'));
const plan = lazyRoute(() => import('@/features/plan'));
const calendar = lazyRoute(() => import('@/features/calendar'));
const diary = lazyRoute(() => import('@/features/diary'));
const explore = lazyRoute(() => import('@/features/explore'));
const shared = lazyRoute(() => import('@/features/shared'));
const stats = lazyRoute(() => import('@/features/stats'));
const settings = lazyRoute(() => import('@/features/settings'));
const profile = lazyRoute(() => import('@/features/profile'));
const notifications = lazyRoute(() => import('@/features/notifications'));
const auth = lazyRoute(() => import('@/features/auth'));
const legal = lazyRoute(() => import('@/features/legal'));
// 같이 편집 참여(/join/:token). 첫 화면 미리 받기(routeTable)에는 넣지 않아요
const join = lazyRoute(() => import('@/features/collab/JoinPage'));

const HomePage = home.Page;
const TripsPage = trips.Page;
const TripEditorPage = tripEditor.Page;
const PlanPage = plan.Page;
const CalendarPage = calendar.Page;
const DiaryPage = diary.Page;
const ExplorePage = explore.Page;
const SharedPage = shared.Page;
const StatsPage = stats.Page;
const SettingsPage = settings.Page;
const ProfilePage = profile.Page;
const NotificationsPage = notifications.Page;
const AuthPage = auth.Page;
const LegalPage = legal.Page;
const JoinPage = join.Page;

const LOADERS: Record<RouteFeature, () => Promise<PageModule>> = {
  home: home.preload,
  trips: trips.preload,
  'trip-editor': tripEditor.preload,
  plan: plan.preload,
  calendar: calendar.preload,
  diary: diary.preload,
  explore: explore.preload,
  shared: shared.preload,
  stats: stats.preload,
  settings: settings.preload,
  profile: profile.preload,
  notifications: notifications.preload,
  auth: auth.preload,
  legal: legal.preload,
};

/** 주소에 맞는 화면 코드를 받는 함수 (아래 <Routes>와 같은 규칙, ./routeTable.ts). 없는 주소면 null. */
export function routeLoaderFor(pathname: string): (() => Promise<unknown>) | null {
  const feature = featureForPath(pathname);
  return feature ? LOADERS[feature] : null;
}

/**
 * 첫 화면 코드를 저장소 준비(IndexedDB 열기)와 동시에 받기 시작해요. 다 받으면(또는 실패하면) 끝나는 Promise.
 * 실패는 삼켜요 — 화면을 그릴 때 lazy가 다시 시도하고 오류 화면을 보여 줘요.
 */
export function preloadRoute(pathname: string): Promise<void> {
  const load = routeLoaderFor(pathname);
  return load ? load().then(() => undefined, () => undefined) : Promise.resolve();
}

function PageFallback() {
  return (
    <div style={{ display: 'grid', gap: 10, flex: 1 }} aria-busy="true" aria-label="화면을 불러오는 중이에요">
      <Skeleton height={34} width={180} />
      <Skeleton height="100%" style={{ minHeight: 320 }} />
    </div>
  );
}

/** /settings — 예전 ?tab=profile 은 독립 프로필 화면으로 바꿔 가요(replace, ./routeTable.ts). */
function SettingsRoute() {
  const location = useLocation();
  const redirect = legacySettingsRedirect(location.search, location.hash);
  return redirect ? <Navigate to={redirect} replace /> : <SettingsPage />;
}

function NotFound() {
  return <EmptyState title="찾는 화면이 없어요" body="주소가 바뀌었거나 없는 화면이에요." actions={<LinkButton to="/" variant="primary">홈으로</LinkButton>} />;
}

export function AppRoutes() {
  const location = useLocation();
  return (
    <Shell>
      <ErrorBoundary resetKey={location.pathname} onReset={resetFailedRoutes}>
        <Suspense fallback={<PageFallback />}>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/trips" element={<TripsPage />} />
            <Route path="/trips/new" element={<TripEditorPage />} />
            <Route path="/trips/:id/edit" element={<TripEditorPage />} />
            <Route path="/plan" element={<PlanPage />} />
            <Route path="/calendar" element={<CalendarPage />} />
            <Route path="/diary" element={<DiaryPage />} />
            <Route path="/explore" element={<ExplorePage />} />
            <Route path="/shared/:token" element={<SharedPage />} />
            <Route path="/join/:token" element={<JoinPage />} />
            <Route path="/stats" element={<StatsPage />} />
            <Route path="/settings" element={<SettingsRoute />} />
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="/notifications" element={<NotificationsPage />} />
            <Route path="/auth" element={<AuthPage />} />
            <Route path="/terms" element={<LegalPage />} />
            <Route path="/privacy" element={<LegalPage />} />
            <Route path="/account-deletion" element={<LegalPage />} />
            <Route path="/support" element={<LegalPage />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
      </ErrorBoundary>
    </Shell>
  );
}
