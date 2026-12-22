import { type ReactNode, Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Link, Outlet, useLocation } from 'react-router';
import { BookOpen, ChartNoAxesColumn, Compass, House, Luggage, Plus, Settings } from 'lucide-react';
import { type BgVariant, getLoadVariant, nextVariant, warmOtherVariant, writeStoredVariant } from './background';
import { afterPriorityImages, priorityImagesSettled, subscribePriorityImages } from './idle';
import { SaveIndicator } from './SaveIndicator';
import { useHideOnScroll } from './useHideOnScroll';
import { useAppState } from '@/data/hooks';
import { inNativeWebView } from '@/platform/native/bridge';
import { FirstRunGate, LoginToast, ProfileEntry } from '@/features/auth/HeaderAccount';
import { CollabNoticeHost, CollabNoticeNote } from '@/features/collab/CollabNoticeHost';
import { useUnreadNotifications } from '@/features/notifications/NotificationBell';
import { OfflineNote } from '@/features/offline/lazy';
import { TutorialGate } from '@/features/tutorial/TutorialGate';
import { ThemeMenu } from '@/features/profile/ThemeMenu';
import { ProfileSync } from '@/features/profile/ProfileSync';
import { Icon, IconLink, LinkButton, Note, cx, useSlidingThumb } from '@/ui';
import { Logo } from '@/ui/Logo';
import styles from './Shell.module.css';
import { useFlag } from '@/parts';

const NAV = [
  { key: 'home', to: '/', label: '홈', icon: House },
  { key: 'trips', to: '/trips', label: '내 여행', icon: Luggage },
  { key: 'diary', to: '/diary', label: '다이어리', icon: BookOpen },
  { key: 'explore', to: '/explore', label: '탐색', icon: Compass },
  { key: 'stats', to: '/stats', label: '통계', icon: ChartNoAxesColumn },
] as const;

type NavKey = (typeof NAV)[number]['key'] | null;

/** 지금 주소가 어느 메뉴에 속하는지. 계획·캘린더·여행 편집은 "내 여행", 공유 일정은 "탐색"에 속해요. */
export function activeNav(pathname: string): NavKey {
  if (pathname === '/') return 'home';
  if (pathname === '/diary') return 'diary';
  if (pathname.startsWith('/trips') || pathname === '/plan' || pathname === '/calendar') return 'trips';
  if (pathname === '/explore' || pathname.startsWith('/shared')) return 'explore';
  if (pathname === '/stats') return 'stats';
  return null;
}

function NavTrack() {
  const location = useLocation();
  const active = activeNav(location.pathname);
  const ref = useRef<HTMLElement>(null);
  // 처음·메뉴가 바뀔 때 재는 시점은 useSlidingThumb 참고(커밋 중에 화면 전체 배치를 억지로 하지 않아요).
  const thumb = useSlidingThumb(ref, '[aria-current="page"]', active ?? '');
  // 폰: 내려 읽을 땐 하단 메뉴를 숨기고, 위로 올리면 다시 보여요(CSS가 폰 너비에서만 써요)
  const tucked = useHideOnScroll(location.pathname);

  return (
    <div className={styles.navHolder} data-tucked={tucked ? '1' : undefined}>
      <nav className={styles.nav} aria-label="주 메뉴" ref={ref}>
        {thumb ? <span className={styles.navThumb} style={{ transform: `translateX(${thumb.x}px)`, width: thumb.w }} aria-hidden="true" /> : null}
        {NAV.map((item) => (
          <Link key={item.key} to={item.to} className={cx(styles.navItem, active === item.key && styles.navItemActive)} aria-current={active === item.key ? 'page' : undefined}>
            <Icon icon={item.icon} size={20} className={styles.navIcon} />
            {item.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}

/** 저작권 표시와 약관·방침·출처 링크. 홈은 한 화면에 들어가야 해서 넣지 않고(설정 › 도움말에 같은 내용이 있어요), 나머지 화면의 맨 아래에 작게 둬요. */
export function LegalFooter() {
  return (
    <footer className={styles.legal}>
      <p className={styles.legalCopy}>© 2026 AMATAcop. All rights reserved.</p>
      <nav className={styles.legalLinks} aria-label="약관과 출처">
        <Link to="/terms">이용약관</Link>
        <Link to="/privacy">개인정보 처리방침</Link>
        <Link to="/settings?tab=help">출처·라이선스</Link>
      </nav>
    </footer>
  );
}

function StorageBanner() {
  const { storage, status } = useAppState();
  if (status === 'loading') return null;
  if (storage.kind === 'memory') {
    return (
      <Note tone="warn" className={styles.banner}>
        {inNativeWebView() ? '기기 저장소를 쓸 수 없어요. 지금 만든 기록은 앱을 닫으면 사라져요. 휴대폰 저장 공간을 확인한 뒤 앱을 다시 열어 주세요.' : '이 브라우저에서는 기기 저장소를 쓸 수 없어요. 지금 만든 기록은 이 탭을 닫으면 사라져요. 설정에서 기록 파일로 내려받아 두세요.'}
      </Note>
    );
  }
  return null;
}

/** 화면(경로)을 옮길 때마다 번갈아 바뀌는 배경. 쿼리만 바뀔 땐 그대로예요. */
function Backdrop({ pathname }: { pathname: string }) {
  const [state, setState] = useState<{ path: string; variant: BgVariant }>(() => ({ path: pathname, variant: getLoadVariant() }));
  const [warm, setWarm] = useState(false);
  const ready = useSyncExternalStore(subscribePriorityImages, priorityImagesSettled, () => true);
  let variant = state.variant;
  if (state.path !== pathname) {
    variant = nextVariant(state.variant);
    setState({ path: pathname, variant });
  }

  useEffect(() => {
    writeStoredVariant(variant);
  }, [variant]);
  // 다른 변형은 첫 화면 사진(LCP 후보)을 다 받은 뒤에 한가할 때 받아요 (대역폭을 다투지 않게).
  useEffect(() => {
    let active = true;
    let cancelWarm: (() => void) | null = null;
    afterPriorityImages(() => {
      if (active) cancelWarm = warmOtherVariant(getLoadVariant(), () => setWarm(true));
    });
    return () => {
      active = false;
      cancelWarm?.();
    };
  }, []);

  // 이번 로드에 먼저 받은 사진(data-keep)은 화면을 옮겨 안 보이게 돼도 떼지 않아요 — 받은 것이 버려지지 않게(P29).
  const kept = getLoadVariant();
  return (
    <div className={styles.backdrop} data-bg={variant} data-ready={ready ? '1' : undefined} data-warm={warm ? '1' : undefined} aria-hidden="true">
      <div className={cx(styles.layer, styles.sunset)} data-active={variant === 'sunset' ? '1' : undefined} data-keep={kept === 'sunset' ? '1' : undefined} />
      <div className={cx(styles.layer, styles.blue)} data-active={variant === 'blue' ? '1' : undefined} data-keep={kept === 'blue' ? '1' : undefined} />
    </div>
  );
}

export function Shell({ children }: { children?: ReactNode }) {
  const location = useLocation();
  const mainRef = useRef<HTMLElement>(null);
  const fit = location.pathname === '/';
  const first = useRef(true);
  // 첫 화면은 페이드 없이 바로 보여요(투명도 0에서 시작하면 첫 화면 사진·글자가 늦게 그려진 것으로 잡혀요 — LCP).
  // 화면을 한 번이라도 옮긴 뒤부터 전환 애니메이션을 써요.
  const [firstPath] = useState(location.pathname);
  const [moved, setMoved] = useState(false);
  if (!moved && location.pathname !== firstPath) setMoved(true);

  // 화면이 바뀌면 본문으로 포커스를 옮기고 맨 위로 (키보드·화면 낭독기)
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    window.scrollTo(0, 0);
    mainRef.current?.focus({ preventScroll: true });
  }, [location.pathname]);

  return (
    <>
      <Backdrop pathname={location.pathname} />
      <FirstRunGate />
      <TutorialGate />
      <LoginToast />
      <CollabNoticeHost />
      <ProfileSync />
      <a href="#main" className={styles.skip}>
        본문으로 건너뛰기
      </a>
      <div className={cx(styles.shell, fit && styles.shellFit)}>
        <header className={styles.topbar}>
          {/* 계정(로그인·내 계정·로그아웃)은 오른쪽 프로필 아이콘 메뉴가 맡아요.
              768px 이상: 로고 → 새 여행 계획 → 메뉴 → (오른쪽 끝) 아이콘. 폰: 로고 … 아이콘 → 새 여행 계획(오른쪽 끝).
              "새 여행 계획"은 크기마다 한 자리에만 보여서(다른 하나는 display:none) 읽는 순서가 보이는 순서와 같아요. */}
          <div className={styles.brandSlot}>
            <Link to="/" className={styles.logo} aria-label="TripDiary 홈">
              <Logo className={styles.logoMark} decorative />
            </Link>
            <NewTripButton className={styles.ctaWide} />
          </div>
          <NavTrack />
          <div className={styles.actions}>
            <SaveIndicator />
            {/* 순서: 프로필(계정 메뉴, 맨 위에 알림) · 화면 테마 · 설정 (소유자 결정 2026-12-10: 종 버튼은 프로필 메뉴 안으로) */}
            <div className={styles.tools}>
              <HeaderProfile />
              <ThemeMenu />
              <IconLink to="/settings" icon={Settings} label="설정" />
            </div>
            <NewTripButton className={styles.ctaNarrow} />
          </div>
        </header>
        <main id="main" className={cx(styles.main, moved && styles.mainAnimated)} tabIndex={-1} ref={mainRef} key={location.pathname}>
          <StorageBanner />
          <Suspense fallback={null}>
            <OfflineNote />
          </Suspense>
          <CollabNoticeNote />
          {children ?? <Outlet />}
        </main>
        {fit ? null : <LegalFooter />}
      </div>
    </>
  );
}

/** 상단 바 프로필(계정 메뉴). 안 읽은 알림 수는 여기서 세어 넘겨요(계정 메뉴 코드는 저장소를 읽지 않게 가볍게 둬요). */
function HeaderProfile() {
  return <ProfileEntry unread={useUnreadNotifications()} />;
}

/** 상단 바의 "새 여행 계획" (넓은 화면은 글자 포함, 1024px 미만·폰은 + 아이콘만) */
function NewTripButton({ className }: { className?: string }) {
  // 화면마다 분홍 버튼은 하나(플래그 shell.onePink): 홈에서만 분홍, 다른 화면은 그 화면의 할 일이 분홍을 가져요(내 여행은 맨 위 여행 칸의 버튼)
  const { pathname } = useLocation();
  const onePink = useFlag('shell.onePink');
  const pink = !onePink || pathname === '/';
  return (
    <LinkButton to="/trips/new" variant={pink ? 'primary' : 'ghost'} className={cx(styles.cta, !pink && styles.ctaQuiet, className)} ariaLabel="새 여행 계획">
      <Icon icon={Plus} size={18} />
      <span className={styles.ctaLabel}>새 여행 계획</span>
    </LinkButton>
  );
}
