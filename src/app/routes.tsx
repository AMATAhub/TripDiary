import { Suspense, lazy } from 'react';
import { Route, Routes, useLocation } from 'react-router';
import { EmptyState, LinkButton, Skeleton } from '@/ui';
import { ErrorBoundary } from './ErrorBoundary';
import { Shell } from './Shell';

// 화면별 코드 분할: 각 기능 폴더의 index.tsx가 기본 내보내기로 화면을 내놓아요.
const HomePage = lazy(() => import('@/features/home'));
const TripsPage = lazy(() => import('@/features/trips'));
const TripEditorPage = lazy(() => import('@/features/trip-editor'));
const PlanPage = lazy(() => import('@/features/plan'));
const CalendarPage = lazy(() => import('@/features/calendar'));
const DiaryPage = lazy(() => import('@/features/diary'));
const ExplorePage = lazy(() => import('@/features/explore'));
const SharedPage = lazy(() => import('@/features/shared'));
const StatsPage = lazy(() => import('@/features/stats'));
const SettingsPage = lazy(() => import('@/features/settings'));
const AuthPage = lazy(() => import('@/features/auth'));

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
