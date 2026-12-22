import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Compass, ExternalLink, Leaf, MapPin, PartyPopper, type LucideIcon } from 'lucide-react';
import { useNow, useTrips } from '@/data/hooks';
import { REGION_COUNTRIES, REGION_GUIDE_CHECKED, REGION_ITEM_KIND_LABEL, type RegionItemKind, defaultRegionGuide, findRegionGuide } from '@/domain/regionGuide';
import { selectHome } from '@/domain/trip';
import { useSkin } from '@/parts';
import { Card, CardHead, Chip, Cover, IconButton, SelectField } from '@/ui';
import styles from './home.module.css';

const KIND_ICON: Record<RegionItemKind, LucideIcon> = { spot: MapPin, festival: PartyPopper, season: Leaf };

/** 카드 사진의 그려질 너비(보유 사진이 있는 교토만 해당): 폰은 칸 폭 전체, 넓은 화면은 약 82% */
const SLIDE_SIZES = '(max-width: 767px) 92vw, 380px';

/** 스크롤이 끝났을 때 한 번 오는 이벤트(scrollend). 없는 브라우저는 스크롤이 잠깐 멈추면 끝난 것으로 봐요. */
const SCROLL_END = typeof window !== 'undefined' && 'onscrollend' in window;

/** 사람이 고른 지역은 이 탭이 열려 있는 동안 기억해요(홈을 다시 열어도 여행 목적지로 덮어쓰지 않게) */
const CHOICE_KEY = 'ttotteona:home-region';
function readChoice(): string | null {
  try {
    return sessionStorage.getItem(CHOICE_KEY);
  } catch {
    return null;
  }
}
function saveChoice(regionId: string): void {
  try {
    sessionStorage.setItem(CHOICE_KEY, regionId);
  } catch {
    // 저장 못 하면 이 화면에서만 기억해요
  }
}

function reducedMotion(): boolean {
  return globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

/**
 * ④ 지역 둘러보기: 나라 → 지역을 고르면 그 지역의 명소·축제·계절 카드를 옆으로 넘겨 봐요.
 * 처음에는 지금·다음 여행의 목적지(없으면 사전의 첫 나라)를 보여 줘요. 자동으로 넘어가지 않아요.
 * 내용은 자체 작성 참고 정보(src/domain/regionGuide.ts)예요.
 */
export function RegionGuideCard() {
  // 제목·"지금 보는 곳"·고른 지역 기억하기는 새 디자인에서만(옛 디자인은 예전 그대로)
  const renewed = useSkin('home.next') === 'tripi';
  const trips = useTrips();
  const now = useNow();
  const { ongoing, next } = selectHome(trips, now);
  const destination = (ongoing ?? next)?.destinations[0];
  const fallback = defaultRegionGuide(destination ? { city: destination.city, countryCode: destination.countryCode } : undefined);
  // 사람이 고르기 전에는 여행이 바뀌면 기본 지역도 따라 바뀌어요
  const [choice, setChoice] = useState<string | null>(() => (renewed ? readChoice() : null));
  const region = (choice ? findRegionGuide(choice) : undefined) ?? fallback;
  const country = REGION_COUNTRIES.find((entry) => entry.code === region.countryCode);
  const count = region.items.length;
  const [position, setPosition] = useState({ region: region.id, index: 0 });
  const index = position.region === region.id ? Math.min(position.index, count - 1) : 0;
  const listRef = useRef<HTMLUListElement>(null);
  const settleTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** 버튼·방향키로 옮겨 가는 중인 카드 번호. 그 자리에 닿기 전에 오는 "스크롤 끝" 신호는 무시해요(번호가 되돌아가 보이지 않게). */
  const pending = useRef<number | null>(null);
  useEffect(() => () => clearTimeout(settleTimer.current), []);

  /** 스크롤이 멈춘 자리에서 맨 앞에 보이는 카드 번호 (끝까지 밀었으면 마지막 카드) */
  const syncFromScroll = () => {
    const list = listRef.current;
    if (!list) return;
    const slides = Array.from(list.children) as HTMLElement[];
    let nearest = 0;
    if (list.scrollLeft >= list.scrollWidth - list.clientWidth - 2) nearest = slides.length - 1;
    else {
      let best = Infinity;
      slides.forEach((slide, slideIndex) => {
        const distance = Math.abs(slide.offsetLeft - list.scrollLeft);
        if (distance < best) {
          best = distance;
          nearest = slideIndex;
        }
      });
    }
    if (pending.current !== null) {
      if (nearest !== pending.current) return;
      pending.current = null;
    }
    setPosition({ region: region.id, index: Math.max(0, nearest) });
  };
  /** 손·휠·포커스로 직접 움직이기 시작하면 옮겨 가던 목표는 잊어요 */
  const release = () => {
    pending.current = null;
  };
  // 스크롤 중간(부드러운 이동 도중)에는 번호를 바꾸지 않아요 — 멈춘 자리에서 한 번만 맞춰요
  const onScroll = () => {
    clearTimeout(settleTimer.current);
    settleTimer.current = setTimeout(syncFromScroll, 150);
  };
  const goTo = (target: number) => {
    const clamped = Math.max(0, Math.min(count - 1, target));
    const list = listRef.current;
    const slide = list?.children[clamped] as HTMLElement | undefined;
    if (list && slide) {
      pending.current = clamped;
      list.scrollTo({ left: slide.offsetLeft, behavior: reducedMotion() ? 'auto' : 'smooth' });
    }
    setPosition({ region: region.id, index: clamped });
  };
  const onKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
    if (event.target !== event.currentTarget) return;
    if (event.key === 'ArrowRight') goTo(index + 1);
    else if (event.key === 'ArrowLeft') goTo(index - 1);
    else if (event.key === 'Home') goTo(0);
    else if (event.key === 'End') goTo(count - 1);
    else return;
    event.preventDefault();
  };
  const pick = (regionId: string) => {
    clearTimeout(settleTimer.current);
    pending.current = null;
    setChoice(regionId);
    if (renewed) saveChoice(regionId);
  };
  const current = region.items[index];

  return (
    <Card variant="strong" labelledBy="home-region">
      <CardHead
        icon={Compass}
        title={renewed ? '다른 지역 둘러보기' : '지역 둘러보기'}
        id="home-region"
        right={
          <div className={styles.regionNav}>
            <p className={styles.regionPos} aria-live="polite" aria-atomic="true">
              <span aria-hidden="true">
                {index + 1} / {count}
              </span>
              <span className="sr-only">{`${region.city} ${count}곳 중 ${index + 1}번째${current ? `, ${current.name}` : ''}`}</span>
            </p>
            <IconButton icon={ChevronLeft} label="이전 장소" size="sm" aria-disabled={index === 0} onClick={() => goTo(index - 1)} />
            <IconButton icon={ChevronRight} label="다음 장소" size="sm" aria-disabled={index >= count - 1} onClick={() => goTo(index + 1)} />
          </div>
        }
      />
      {renewed ? (
        <p className={styles.regionNow}>
          지금 보는 곳: {region.city}, {country?.name ?? ''}
        </p>
      ) : null}
      <div className={styles.regionPickers}>
        <SelectField
          label="나라 선택"
          hideLabel
          className={styles.regionSelect}
          value={region.countryCode}
          onChange={(code) => {
            const first = REGION_COUNTRIES.find((entry) => entry.code === code)?.regions[0];
            if (first) pick(first.id);
          }}
          options={REGION_COUNTRIES.map((entry) => ({ value: entry.code, label: entry.name }))}
        />
        <SelectField label="지역 선택" hideLabel className={styles.regionSelect} value={region.id} onChange={pick} options={(country?.regions ?? [region]).map((entry) => ({ value: entry.id, label: entry.city }))} />
      </div>
      <ul key={region.id} ref={listRef} className={styles.regionTrack} aria-label={`${region.city}의 명소와 축제`} tabIndex={0} onKeyDown={onKeyDown} onScroll={SCROLL_END ? undefined : onScroll} onScrollEnd={SCROLL_END ? syncFromScroll : undefined} onPointerDown={release} onWheel={release} onFocus={(event) => { if (event.target !== event.currentTarget) release(); }}>
        {region.items.map((item) => (
          <li key={item.id} className={styles.regionSlide}>
            {/* 첫 화면의 우선순위 사진은 다음 여행 카드 사진이라 여기는 우선순위 없이 받아요(첫 화면 사진을 칠한 뒤, 화면에 가까운 것부터) */}
            <Cover src={item.image} seed={item.name} sizes={SLIDE_SIZES} className={styles.regionCover} />
            <div className={styles.regionScrim} />
            <div className={styles.regionKind}>
              <Chip variant="photo" icon={KIND_ICON[item.kind]}>
                {REGION_ITEM_KIND_LABEL[item.kind]}
              </Chip>
            </div>
            <div className={styles.regionText}>
              <h3 className={styles.regionName}>{item.name}</h3>
              <p className={styles.regionSummary}>{item.summary}</p>
              {item.when || item.url ? (
                <p className={styles.regionMeta}>
                  {item.when ? (
                    <span className={styles.regionWhen}>
                      <CalendarDays size={12} aria-hidden="true" />
                      {item.when}
                    </span>
                  ) : null}
                  {item.url ? (
                    <a className={styles.regionLink} href={item.url} target="_blank" rel="noopener noreferrer" aria-label={`${item.name} 공식 사이트 (새 창)`}>
                      공식 사이트
                      <ExternalLink size={12} aria-hidden="true" />
                    </a>
                  ) : null}
                </p>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
      <p className={styles.regionNote}>참고 정보 · 일정은 공식 사이트에서 확인하세요 · 확인 {REGION_GUIDE_CHECKED}</p>
    </Card>
  );
}
