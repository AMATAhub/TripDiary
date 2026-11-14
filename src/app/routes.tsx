import { Suspense, lazy } from 'react';
import { Route, Routes, useLocation } from 'react-router';
import { EmptyState, LinkButton, Skeleton } from '@/ui';
import { ErrorBoundary } from './ErrorBoundary';
import { Shell } from './Shell';

// 화면별 코드 분할: 각 기능 폴더의 index.tsx가 기본 내보내기로 화면을 내놓아요.
const loadHome = () => import('@/features/home');
const loadTrips = () => import('@/features/trips');
const loadTripEditor = () => import('@/features/trip-editor');
const loadPlan = () => import('@/features/plan');
const loadCalendar = () => import('@/features/calendar');
const loadDiary = () => import('@/features/diary');
const loadExplore = () => import('@/features/explore');
const loadShared = () => import('@/features/shared');
const loadStats = () => import('@/features/stats');
const loadSettings = () => import('@/features/settings');
const loadAuth = () => import('@/features/auth');

const HomePage = lazy(loadHome);
const TripsPage = lazy(loadTrips);
const TripEditorPage = lazy(loadTripEditor);
const PlanPage = lazy(loadPlan);
const CalendarPage = lazy(loadCalendar);
const DiaryPage = lazy(loadDiary);
const ExplorePage = lazy(loadExplore);
const SharedPage = lazy(loadShared);
const StatsPage = lazy(loadStats);
const SettingsPage = lazy(loadSettings);
const AuthPage = lazy(loadAuth);

/** 주소에 맞는 화면 코드를 고르는 규칙 (아래 <Routes>와 같은 순서). 없는 주소면 null. */
export function routeLoaderFor(pathname: string): (() => Promise<unknown>) | null {
  const path = pathname.replace(/\/+$/, '') || '/';
  if (path === '/') return loadHome;
  if (path === '/trips') return loadTrips;
  if (path === '/trips/new' || /^\/trips\/[^/]+\/edit$/.test(path)) return loadTripEditor;
  if (path === '/plan') return loadPlan;
  if (path === '/calendar') return loadCalendar;
  if (path === '/diary') return loadDiary;
  if (path === '/explore') return loadExplore;
  if (/^\/shared\/[^/]+$/.test(path)) return loadShared;
  if (path === '/stats') return loadStats;
  if (path === '/settings') return loadSettings;
  if (path === '/auth') return loadAuth;
  return null;
}

/**
 * 첫 화면 코드를 저장소 준비(IndexedDB 열기)와 동시에 받기 시작해요.
 * 같은 import()라 React.lazy가 나중에 부를 때 이미 받아 둔 것을 써요. 실패는 lazy 쪽이 다시 보여 줘요.
 */
export function preloadRoute(pathname: string): void {
  routeLoaderFor(pathname)?.().catch(() => undefined);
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
