import { type ComponentType, Suspense, lazy, useState } from 'react';
import { Route, Routes, useLocation } from 'react-router';
import { EmptyState, LinkButton, Skeleton } from '@/ui';
import { ErrorBoundary } from './ErrorBoundary';
import { Shell } from './Shell';

// 화면별 코드 분할: 각 기능 폴더의 index.tsx가 기본 내보내기로 화면을 내놓아요.
type PageModule = { default: ComponentType };

/**
 * React.lazy와 같지만, 이미 받아 둔 화면이면 처음부터 바로 그려요.
 * React.lazy는 모듈이 이미 있어도 첫 렌더에서 한 번 멈추고(fallback을 커밋) 내용 공개를 최대 300ms 늦춰요 —
 * 첫 화면 사진(LCP)이 그만큼 늦게 그려졌어요. main.tsx가 첫 화면 코드를 저장소와 같이 받아 두고 렌더해요.
 */
function lazyRoute(load: () => Promise<PageModule>) {
  let ready: ComponentType | null = null;
  const preload = () =>
    load().then((module) => {
      ready = module.default;
      return module;
    });
  // React.lazy는 거절된 import를 기억해서 다시 연결돼도 계속 실패해요.
  // 실패하면 다음 마운트(다시 시도·재이동) 때 import를 다시 부르도록 lazy 인스턴스를 새로 만들어요.
  let current = createLazy();
  function createLazy() {
    const instance = lazy(() =>
      preload().catch((error: unknown) => {
        if (current === instance) current = createLazy();
        throw error;
      }),
    );
    return instance;
  }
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
const auth = lazyRoute(() => import('@/features/auth'));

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
const AuthPage = auth.Page;

/** 주소에 맞는 화면 코드를 받는 함수 (아래 <Routes>와 같은 규칙). 없는 주소면 null. */
export function routeLoaderFor(pathname: string): (() => Promise<unknown>) | null {
  const path = pathname.replace(/\/+$/, '') || '/';
  if (path === '/') return home.preload;
  if (path === '/trips') return trips.preload;
  if (path === '/trips/new' || /^\/trips\/[^/]+\/edit$/.test(path)) return tripEditor.preload;
  if (path === '/plan') return plan.preload;
  if (path === '/calendar') return calendar.preload;
  if (path === '/diary') return diary.preload;
  if (path === '/explore') return explore.preload;
  if (/^\/shared\/[^/]+$/.test(path)) return shared.preload;
  if (path === '/stats') return stats.preload;
  if (path === '/settings') return settings.preload;
  if (path === '/auth') return auth.preload;
  return null;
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

function NotFound() {
  return <EmptyState title="찾는 화면이 없어요" body="주소가 바뀌었거나 없는 화면이에요." actions={<LinkButton to="/" variant="primary">홈으로</LinkButton>} />;
}

export function AppRoutes() {
  const location = useLocation();
  return (
    <Shell>
      <ErrorBoundary resetKey={location.pathname}>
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
            <Route path="/stats" element={<StatsPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/auth" element={<AuthPage />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
      </ErrorBoundary>
    </Shell>
  );
}
