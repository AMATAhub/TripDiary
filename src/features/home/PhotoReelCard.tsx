import { type KeyboardEvent, type PointerEvent as ReactPointerEvent, type RefObject, createContext, useContext, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Link } from 'react-router';
import { BookOpen, ChevronLeft, ChevronRight, ImagePlus, Images, MapPin, Pause, Play, SlidersHorizontal, X } from 'lucide-react';
import { useImageUrl, useNow, usePhotos, useTrips } from '@/data/hooks';
import { formatMonthDay } from '@/domain/date';
import { selectHome } from '@/domain/trip';
import type { Trip } from '@/domain/types';
import { Card, CardHead, Chip, Cover, IconButton, LinkButton, PillTabs, SelectField, cx } from '@/ui';
import { ALL_TRIPS, REEL_INTERVAL_MS, type ReelFit, type ReelSettings, type ReelSlide, type ReelSpeed, type ReelTripOption, readReelSettings, reelSlides, reelTripOptions, saveReelSettings, slideDiaryLink, wrapIndex } from './photoReel';
import styles from './home.module.css';

/** 홈 편집 중이면 true (사진 카드가 저절로 넘어가지 않아요) */
export const HomeEditingContext = createContext(false);

/**
 * 사진 칸의 그려질 너비(첫 화면의 가장 큰 사진 = LCP 후보). object-fit: cover라 "높이 × 1.5"와 너비 중 큰 쪽:
 * 모바일 ≈ 화면 폭 − 64px, 768~1199px 두 칸을 다 쓰는 L ≈ 90vw, 1200px 이상 L(12칸 중 5칸) ≈ 34vw (1280 → 435px, 1440 → 490px).
 */
export const PHOTO_REEL_SIZES = '(max-width: 767px) calc(100vw - 64px), (max-width: 1199px) 90vw, 34vw';
/** 사진이 없을 때 보여 주는 예시 사진 (다음 여행 카드의 교토 사진과 겹치지 않게 다른 장) */
export const PHOTO_REEL_SAMPLE = 'asset:/img/kyoto-b.webp';
/** 옆으로 넘어가는 시간(ms). 움직임 줄이기에서는 바로 바뀌어요. */
const SLIDE_MS = 900;
/** 이만큼 밀면 넘겨요(px) */
const SWIPE_PX = 48;

const SPEED_ITEMS = [
  { value: 'slow', label: '느리게' },
  { value: 'normal', label: '보통' },
  { value: 'fast', label: '빠르게' },
] as const satisfies readonly { value: ReelSpeed; label: string }[];
const FIT_ITEMS = [
  { value: 'cover', label: '채우기' },
  { value: 'contain', label: '원본 비율' },
] as const satisfies readonly { value: ReelFit; label: string }[];

// ───────────── 기기·화면 상태 ─────────────

const REDUCED = '(prefers-reduced-motion: reduce)';
function subscribeReduced(listener: () => void): () => void {
  const query = globalThis.matchMedia?.(REDUCED);
  query?.addEventListener('change', listener);
  return () => query?.removeEventListener('change', listener);
}
const readReduced = () => globalThis.matchMedia?.(REDUCED).matches ?? false;

function subscribeVisibility(listener: () => void): () => void {
  document.addEventListener('visibilitychange', listener);
  return () => document.removeEventListener('visibilitychange', listener);
}
const readHidden = () => document.visibilityState === 'hidden';

/** 카드가 화면 밖(20% 미만 보임)이면 true */
function useOffscreen(ref: RefObject<HTMLElement | null>): boolean {
  const [offscreen, setOffscreen] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver((entries) => {
      const entry = entries[entries.length - 1];
      if (entry) setOffscreen(!entry.isIntersecting || entry.intersectionRatio < 0.2);
    }, { threshold: [0, 0.2, 0.5] });
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return offscreen;
}

function useReelSettings(): [ReelSettings, (patch: Partial<ReelSettings>) => void] {
  const [settings, setSettings] = useState(readReelSettings);
  const update = (patch: Partial<ReelSettings>) =>
    setSettings((current) => {
      const next = { ...current, ...patch };
      saveReelSettings(next);
      return next;
    });
  return [settings, update];
}

// ───────────── 카드 ─────────────

/**
 * ⑥ 함께한 사진: 다이어리에 넣은 사진이 옆으로 천천히 넘어가요(사진당 약 7초, 느리게·보통·빠르게).
 * - 재생·일시정지(WCAG 2.2.2), 이전·다음, "3 / 24", 스와이프, 방향키. 마우스를 올리거나 포커스가 들어오면,
 *   탭이 숨겨지거나 카드가 화면 밖이면, 설정을 열었거나 홈 편집 중이면 멈춰요. 움직임 줄이기에서는 저절로 넘기지 않아요.
 * - 손으로 넘기면(버튼·스와이프·방향키) 재생 상태는 그대로 두고 그 사진부터 시간을 다시 재요.
 * - 썸네일을 먼저 그리고 지금 사진만 큰 파일을 받아요. 그려 두는 사진은 앞·지금·뒤 3장뿐이에요.
 * - 사진이 없으면 예시 사진(교토) + "사진 가져오기"·"다이어리 열기".
 */
export function PhotoReelCard() {
  const trips = useTrips();
  const photos = usePhotos();
  const [settings, update] = useReelSettings();
  const options = useMemo(() => reelTripOptions(trips, photos), [trips, photos]);
  // 고른 여행에 사진이 없어졌으면(지웠거나 보관) 모든 여행으로 봐요
  const tripFilter = settings.trip !== ALL_TRIPS && options.some((option) => option.value === settings.trip) ? settings.trip : ALL_TRIPS;
  const slides = useMemo(() => reelSlides(trips, photos, tripFilter), [trips, photos, tripFilter]);
  if (slides.length === 0) return <SampleReel trips={trips} />;
  return <Reel slides={slides} settings={settings} update={update} tripFilter={tripFilter} options={options} />;
}

function importLink(trips: readonly Trip[], now: Date): string {
  const { ongoing, past } = selectHome(trips, now);
  const started = ongoing ?? past.find((trip) => !trip.isSample);
  return started ? `/diary?trip=${encodeURIComponent(started.id)}&import=1` : '/trips/new?intent=photos';
}

function SampleReel({ trips }: { trips: readonly Trip[] }) {
  const now = useNow();
  return (
    <Card variant="strong" labelledBy="home-photos" className={styles.reel}>
      <CardHead icon={Images} title="함께한 사진" id="home-photos" />
      <div className={styles.reelStage}>
        {/* 첫 실행 홈의 가장 큰 사진(LCP): 바로, 높은 우선순위로 받아요 (src/app/lcpHint.ts FIRST_RUN_HINTS와 같은 sizes) */}
        <Cover src={PHOTO_REEL_SAMPLE} seed="교토" priority sizes={PHOTO_REEL_SIZES} className={styles.reelCover} />
        <span className={styles.reelSampleChip}>
          <Chip variant="photo">예시</Chip>
        </span>
        <div className={cx(styles.reelPlate, styles.reelEmptyPlate)}>
          <p className={styles.reelEmptyText}>다이어리에 사진을 넣으면 여기서 천천히 넘겨 보여 줘요.</p>
          <div className={styles.reelActions}>
            <LinkButton to={importLink(trips, now)} variant="primary" size="sm" icon={ImagePlus}>
              사진 가져오기
            </LinkButton>
            <LinkButton to="/diary" size="sm" icon={BookOpen}>
              다이어리 열기
            </LinkButton>
          </div>
        </div>
      </div>
    </Card>
  );
}

type Phase = 'idle' | 'next' | 'prev';

function Reel({ slides, settings, update, tripFilter, options }: { slides: ReelSlide[]; settings: ReelSettings; update: (patch: Partial<ReelSettings>) => void; tripFilter: string; options: ReelTripOption[] }) {
  const count = slides.length;
  const editing = useContext(HomeEditingContext);
  const reduced = useSyncExternalStore(subscribeReduced, readReduced, () => false);
  const hidden = useSyncExternalStore(subscribeVisibility, readHidden, () => false);
  const cardRef = useRef<HTMLDivElement>(null);
  const offscreen = useOffscreen(cardRef);
  const panelId = useId();

  // 지금 사진: 여행 고르기가 바뀌면 처음부터
  const [position, setPosition] = useState({ key: tripFilter, index: 0 });
  const index = position.key === tripFilter ? wrapIndex(position.index, count) : 0;
  const setIndex = (next: number) => setPosition({ key: tripFilter, index: wrapIndex(next, count) });
  const [phase, setPhase] = useState<Phase>('idle');
  const [drag, setDrag] = useState(0);
  const [panelOpen, setPanelOpen] = useState(false);
  const [userPaused, setUserPaused] = useState(() => !settings.autoplay);
  const [hoverPause, setHoverPause] = useState(false);
  const [focusPause, setFocusPause] = useState(false);
  const swipe = useRef<{ id: number; x: number; y: number; active: boolean } | null>(null);
  const settleTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const canAuto = !reduced && count > 1;
  const running = canAuto && !userPaused && !hoverPause && !focusPause && !hidden && !offscreen && !panelOpen && !editing && phase === 'idle' && drag === 0;

  /** 넘어가는 움직임이 끝나면 다음 사진을 가운데로 (transitionend가 오지 않아도 시간이 지나면) */
  const finish = (direction: Exclude<Phase, 'idle'>) => {
    clearTimeout(settleTimer.current);
    setPhase('idle');
    setDrag(0);
    setPosition((current) => ({ key: tripFilter, index: wrapIndex((current.key === tripFilter ? current.index : 0) + (direction === 'next' ? 1 : -1), count) }));
  };
  const go = (direction: Exclude<Phase, 'idle'>) => {
    if (count < 2) return;
    if (phase !== 'idle') {
      // 넘어가는 중에 또 누르면 그 움직임을 바로 마치고 한 장 더 넘겨요(눌린 클릭이 버려지지 않게)
      clearTimeout(settleTimer.current);
      setPhase('idle');
      setDrag(0);
      setIndex(index + (phase === 'next' ? 1 : -1) + (direction === 'next' ? 1 : -1));
      return;
    }
    if (reduced) {
      setDrag(0);
      setIndex(index + (direction === 'next' ? 1 : -1));
      return;
    }
    setPhase(direction);
    clearTimeout(settleTimer.current);
    settleTimer.current = setTimeout(() => finish(direction), SLIDE_MS + 150);
  };
  useEffect(() => () => clearTimeout(settleTimer.current), []);

  // 자동 넘기기: 사진이 바뀔 때마다 시간을 다시 재요(손으로 넘겨도 그 사진을 온전히 보여 줘요)
  const interval = REEL_INTERVAL_MS[settings.speed];
  useEffect(() => {
    if (!running) return;
    const timer = setTimeout(() => go('next'), interval);
    return () => clearTimeout(timer);
    // go는 렌더마다 새로 만들어지지만 index·phase가 바뀌면 이 효과도 다시 돌아요
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running, interval, index]);

  const togglePlay = () => {
    if (userPaused) {
      // 재생을 누르면 마우스·포커스가 카드 안에 있어도 바로 다시 넘어가요(누른 효과가 보이게)
      setHoverPause(false);
      setFocusPause(false);
      setUserPaused(false);
    } else setUserPaused(true);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return;
    if (event.key === 'ArrowRight') go('next');
    else if (event.key === 'ArrowLeft') go('prev');
    else if (event.key === 'Home') setIndex(0);
    else if (event.key === 'End') setIndex(count - 1);
    else return;
    event.preventDefault();
  };

  // 스와이프: 가로로 미는 동작만 가져오고(touch-action: pan-y) 세로 스크롤은 그대로 둬요
  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (count < 2 || phase !== 'idle' || !event.isPrimary || event.button !== 0) return;
    if ((event.target as Element).closest('a, button, input, select, label')) return;
    swipe.current = { id: event.pointerId, x: event.clientX, y: event.clientY, active: false };
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = swipe.current;
    if (!start || start.id !== event.pointerId) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (!start.active) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
        swipe.current = null;
        return;
      }
      if (Math.abs(dx) < 8) return;
      start.active = true;
      event.currentTarget.setPointerCapture?.(event.pointerId);
    }
    setDrag(dx);
  };
  const endSwipe = (event: ReactPointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const start = swipe.current;
    swipe.current = null;
    if (!start || start.id !== event.pointerId || !start.active) return;
    const dx = event.clientX - start.x;
    if (!cancelled && dx <= -SWIPE_PX) go('next');
    else if (!cancelled && dx >= SWIPE_PX) go('prev');
    else setDrag(0);
  };

  const current = slides[index];
  const windowSlides = count === 1 ? [{ slide: slides[0]!, slot: 0 }] : [-1, 0, 1].map((offset) => ({ slide: slides[wrapIndex(index + offset, count)]!, slot: offset }));
  const seen = new Map<string, number>();
  const keyed = windowSlides.map((entry) => {
    const n = seen.get(entry.slide.photoId) ?? 0;
    seen.set(entry.slide.photoId, n + 1);
    return { ...entry, key: `${entry.slide.photoId}#${n}` };
  });
  const base = count === 1 ? 0 : -100;
  const shift = phase === 'next' ? -100 : phase === 'prev' ? 100 : 0;
  const trackStyle = {
    transform: drag !== 0 && phase === 'idle' ? `translateX(calc(${base}% + ${drag}px))` : `translateX(${base + shift}%)`,
    transition: phase === 'idle' || reduced ? 'none' : `transform ${SLIDE_MS}ms cubic-bezier(0.45, 0, 0.25, 1)`,
  };

  const playLabel = userPaused ? '슬라이드쇼 재생' : '슬라이드쇼 일시정지';
  const announce = !running;

  return (
    <div
      ref={cardRef}
      className={styles.reelHost}
      data-playing={running ? 'true' : 'false'}
      onPointerEnter={(event) => {
        if (event.pointerType === 'mouse') setHoverPause(true);
      }}
      onPointerLeave={(event) => {
        if (event.pointerType === 'mouse') setHoverPause(false);
      }}
      onFocus={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocusPause(true);
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocusPause(false);
      }}
    >
      <Card variant="strong" labelledBy="home-photos" className={styles.reel}>
        <CardHead
          icon={Images}
          title="함께한 사진"
          id="home-photos"
          right={
            <div className={styles.reelNav}>
              <p className={styles.reelPos} aria-live={announce ? 'polite' : 'off'} aria-atomic="true">
                <span aria-hidden="true">
                  {index + 1} / {count}
                </span>
                <span className="sr-only">{`사진 ${count}장 중 ${index + 1}번째${current ? `, ${current.tripName}` : ''}`}</span>
              </p>
              {canAuto ? <IconButton icon={userPaused ? Play : Pause} label={playLabel} size="sm" onClick={togglePlay} /> : null}
              <IconButton icon={SlidersHorizontal} label="사진 보기 설정" size="sm" aria-expanded={panelOpen} aria-controls={panelId} onClick={() => setPanelOpen((open) => !open)} />
            </div>
          }
        />
        <div
          className={styles.reelStage}
          role="group"
          aria-roledescription="슬라이드쇼"
          aria-label="여행 사진"
          tabIndex={0}
          onKeyDown={onKeyDown}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={(event) => endSwipe(event, false)}
          onPointerCancel={(event) => endSwipe(event, true)}
          data-fit={settings.fit}
        >
          <div className={styles.reelTrack} style={trackStyle} onTransitionEnd={(event) => {
            if (event.target === event.currentTarget && phase !== 'idle') finish(phase);
          }}>
            {keyed.map(({ slide, slot, key }) => (
              <ReelSlideView key={key} slide={slide} active={slot === 0} fit={settings.fit} label={`${slide.tripName} 사진${slide.date ? `, ${formatMonthDay(slide.date)}` : ''}`} />
            ))}
          </div>
          {count > 1 ? (
            <>
              <IconButton icon={ChevronLeft} label="이전 사진" variant="photo" size="sm" className={cx(styles.reelArrow, styles.reelArrowPrev)} onClick={() => go('prev')} />
              <IconButton icon={ChevronRight} label="다음 사진" variant="photo" size="sm" className={cx(styles.reelArrow, styles.reelArrowNext)} onClick={() => go('next')} />
            </>
          ) : null}
          {current ? (
            <div className={styles.reelPlate}>
              <p className={`display ${styles.reelTrip}`}>{current.tripName}</p>
              <p className={styles.reelMeta}>
                {current.date ? <span>{formatMonthDay(current.date)}</span> : null}
                <Link className={styles.reelPlace} to={slideDiaryLink(current)} aria-label={`${current.placeName ?? '그날 기록'} — ${current.tripName}${current.date ? ` ${formatMonthDay(current.date)}` : ''} 다이어리 열기`}>
                  <MapPin size={12} aria-hidden="true" />
                  {current.placeName ?? '그날 기록'}
                </Link>
              </p>
            </div>
          ) : null}
          {panelOpen ? (
            <ReelSettingsPanel
              id={panelId}
              settings={settings}
              update={(patch) => {
                update(patch);
                // "자동으로 넘기기"를 바꾸면 지금 재생 상태도 같이 바꿔요
                if (patch.autoplay !== undefined) setUserPaused(!patch.autoplay);
              }}
              tripFilter={tripFilter}
              options={options}
              reduced={reduced}
              onClose={() => setPanelOpen(false)}
            />
          ) : null}
        </div>
      </Card>
    </div>
  );
}

/** 사진 한 장: 썸네일을 먼저 그리고, 지금 사진이면 큰 파일을 받아 위에 얹어요. 원본 비율이면 흐린 썸네일을 배경으로 깔아요. */
function ReelSlideView({ slide, active, fit, label }: { slide: ReelSlide; active: boolean; fit: ReelFit; label: string }) {
  const ref = `photo:${slide.photoId}`;
  const thumb = useImageUrl(ref, 'thumb');
  const full = useImageUrl(active ? ref : undefined, 'full');
  return (
    <div className={styles.reelSlide} aria-hidden={active ? undefined : true}>
      {fit === 'contain' && thumb.url ? <img className={styles.reelBackdrop} src={thumb.url} alt="" decoding="async" /> : null}
      {thumb.url ? <img className={styles.reelImg} src={thumb.url} alt={full.url ? '' : label} decoding="async" /> : null}
      {full.url ? <img className={styles.reelImg} src={full.url} alt={label} decoding="async" /> : null}
    </div>
  );
}

function ReelSettingsPanel({ id, settings, update, tripFilter, options, reduced, onClose }: { id: string; settings: ReelSettings; update: (patch: Partial<ReelSettings>) => void; tripFilter: string; options: ReelTripOption[]; reduced: boolean; onClose: () => void }) {
  const total = options.reduce((sum, option) => sum + option.count, 0);
  return (
    <div id={id} className={styles.reelPanel} role="group" aria-label="사진 보기 설정" onKeyDown={(event) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    }}>
      <div className={styles.reelPanelHead}>
        <p className={styles.reelPanelTitle}>사진 보기 설정</p>
        <IconButton icon={X} label="설정 닫기" size="sm" onClick={onClose} />
      </div>
      <div className={styles.reelPanelRow}>
        <span className={styles.reelPanelLabel} aria-hidden="true">
          보여 줄 여행
        </span>
        <SelectField label="보여 줄 여행" hideLabel className={styles.reelSelect} value={tripFilter} onChange={(trip) => update({ trip })} options={[{ value: ALL_TRIPS, label: `모든 여행 · ${total}장` }, ...options]} />
      </div>
      <div className={styles.reelPanelRow}>
        <span className={styles.reelPanelLabel}>넘기는 속도</span>
        <PillTabs items={SPEED_ITEMS} value={settings.speed} onChange={(speed) => update({ speed })} label="넘기는 속도" />
      </div>
      <div className={styles.reelPanelRow}>
        <span className={styles.reelPanelLabel}>사진 맞춤</span>
        <PillTabs items={FIT_ITEMS} value={settings.fit} onChange={(fit) => update({ fit })} label="사진 맞춤" />
      </div>
      <label className={styles.reelCheck}>
        <input type="checkbox" checked={settings.autoplay && !reduced} disabled={reduced} onChange={(event) => update({ autoplay: event.target.checked })} />
        홈을 열면 자동으로 넘기기
      </label>
      {reduced ? <p className={styles.reelPanelNote}>기기의 움직임 줄이기 설정이 켜져 있어 손으로만 넘겨요.</p> : null}
    </div>
  );
}
