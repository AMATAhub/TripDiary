import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Compass, ExternalLink, Leaf, MapPin, PartyPopper, type LucideIcon } from 'lucide-react';
import { useNow, useTrips } from '@/data/hooks';
import { REGION_COUNTRIES, REGION_GUIDE_CHECKED, REGION_ITEM_KIND_LABEL, type RegionItemKind, defaultRegionGuide, findRegionGuide } from '@/domain/regionGuide';
import { selectHome } from '@/domain/trip';
import { Card, CardHead, Chip, Cover, IconButton, SelectField } from '@/ui';
import styles from './home.module.css';

const KIND_ICON: Record<RegionItemKind, LucideIcon> = { spot: MapPin, festival: PartyPopper, season: Leaf };

/** 카드 사진의 그려질 너비(보유 사진이 있는 교토만 해당): 칸 폭의 약 82% */
const SLIDE_SIZES = '(max-width: 767px) 300px, 380px';

function reducedMotion(): boolean {
  return globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

/**
 * ④ 지역 둘러보기: 나라 → 지역을 고르면 그 지역의 명소·축제·계절 카드를 옆으로 넘겨 봐요.
 * 처음에는 지금·다음 여행의 목적지(없으면 사전의 첫 나라)를 보여 줘요. 자동으로 넘어가지 않아요.
 * 내용은 자체 작성 참고 정보(src/domain/regionGuide.ts)예요.
 */
export function RegionGuideCard() {
  const trips = useTrips();
  const now = useNow();
  const { ongoing, next } = selectHome(trips, now);
  const destination = (ongoing ?? next)?.destinations[0];
  const fallback = defaultRegionGuide(destination ? { city: destination.city, countryCode: destination.countryCode } : undefined);
  // 사람이 고르기 전에는 여행이 바뀌면 기본 지역도 따라 바뀌어요
  const [choice, setChoice] = useState<string | null>(null);
  const region = (choice ? findRegionGuide(choice) : undefined) ?? fallback;
  const country = REGION_COUNTRIES.find((entry) => entry.code === region.countryCode);
  const count = region.items.length;
  const [position, setPosition] = useState({ region: region.id, index: 0 });
  const index = position.region === region.id ? Math.min(position.index, count - 1) : 0;
  const listRef = useRef<HTMLUListElement>(null);
  const settleTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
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
    setPosition({ region: region.id, index: Math.max(0, nearest) });
  };
  const onScroll = () => {
    clearTimeout(settleTimer.current);
    settleTimer.current = setTimeout(syncFromScroll, 90);
  };
  const goTo = (target: number) => {
    const clamped = Math.max(0, Math.min(count - 1, target));
    const list = listRef.current;
    const slide = list?.children[clamped] as HTMLElement | undefined;
    if (list && slide) list.scrollTo({ left: slide.offsetLeft, behavior: reducedMotion() ? 'auto' : 'smooth' });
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
    setChoice(regionId);
  };
  const current = region.items[index];

  return (
    <Card variant="strong" labelledBy="home-region">
      <CardHead
        icon={Compass}
        title="지역 둘러보기"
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
      <ul key={region.id} ref={listRef} className={styles.regionTrack} aria-label={`${region.city}의 명소와 축제`} tabIndex={0} onKeyDown={onKeyDown} onScroll={onScroll}>
        {region.items.map((item) => (
          <li key={item.id} className={styles.regionSlide}>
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
