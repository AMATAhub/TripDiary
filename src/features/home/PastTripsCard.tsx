import { type KeyboardEvent, type PointerEvent, useRef, useState } from 'react';
import { ArrowUpRight, ChevronLeft, ChevronRight, History } from 'lucide-react';
import { useNow, usePhotos, useTrips } from '@/data/hooks';
import { formatRange } from '@/domain/date';
import { planVsActual, planVsActualLabel, selectHome, tripCoverRef, tripTitlePlace } from '@/domain/trip';
import type { Trip } from '@/domain/types';
import { Card, CardHead, Chip, Cover, IconButton, IconLink } from '@/ui';
import styles from './home.module.css';

/**
 * 맨 앞 카드 사진의 그려질 너비. 세로로 긴 칸(모바일 약 216×256px)이라 높이 × 1.5로 적어요.
 * 데모 데이터가 있는 모바일 홈의 LCP 요소예요.
 */
const PAST_FRONT_SIZES = '(max-width: 767px) 384px, 480px';

/** 스택 카드 사진: 여행 표지 → 첫 사진 → 사진이 있는 첫 장소 → (없으면 이름으로 만든 그림) */
function stackCoverRef(trip: Trip, photos: Parameters<typeof tripCoverRef>[1]): string | undefined {
  return tripCoverRef(trip, photos) ?? trip.places.find((place) => place.image)?.image;
}

function tripTags(trip: Trip, photoCount: number, progress: string | null): string[] {
  const tags: string[] = [];
  if (trip.isSample) tags.push('샘플 여행');
  // 계획과 기록이 한 타임라인 (PRD AC-ID1-3): "계획 N곳 · 다녀옴 M곳"
  if (progress) tags.push(progress);
  if (trip.companionStyle) tags.push(trip.companionStyle);
  if (trip.themes[0]) tags.push(trip.themes[0]);
  if (photoCount > 0) tags.push(`사진 ${photoCount}장`);
  else if (!progress) tags.push(`방문 ${trip.visits.length}곳`);
  return tags.slice(0, 3);
}

/** ④ 지난 여행: 대표 카드 + 뒤로 세워진 카드 스택. ‹ ›·스와이프·화살표 키로 넘겨요. */
export function PastTripsCard() {
  const trips = useTrips();
  const photos = usePhotos();
  const now = useNow();
  const { past } = selectHome(trips, now);
  const [index, setIndex] = useState(0);
  const swipe = useRef<{ id: number; x: number } | null>(null);
  const count = past.length;
  const current = count > 0 ? ((index % count) + count) % count : 0;

  const go = (delta: number) => {
    if (count > 1) setIndex((value) => value + delta);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowRight') go(1);
    else if (event.key === 'ArrowLeft') go(-1);
    else return;
    event.preventDefault();
  };
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    swipe.current = { id: event.pointerId, x: event.clientX };
  };
  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    const state = swipe.current;
    swipe.current = null;
    if (!state || state.id !== event.pointerId) return;
    const dx = event.clientX - state.x;
    if (Math.abs(dx) > 40) go(dx < 0 ? 1 : -1);
  };

  return (
    <Card variant="strong" labelledBy="home-past">
      <CardHead icon={History} title="지난 여행" id="home-past" right={<Chip to="/trips?filter=past">모두 보기</Chip>} />
      {count === 0 ? (
        <div className={styles.stack}>
          {[0, 1, 2, 3].map((pos) => (
            <div key={pos} className={`${styles.stackCard} ${styles.stackGhost}`} data-pos={pos} aria-hidden={pos > 0}>
              {pos === 0 ? <p className={styles.stackEmptyText}>다녀온 여행을 사진으로 남겨요</p> : null}
            </div>
          ))}
        </div>
      ) : (
        <div
          className={styles.stack}
          role="group"
          aria-roledescription="카드 묶음"
          aria-label={`지난 여행 ${count}개 중 ${current + 1}번째. 왼쪽·오른쪽 화살표 키로 넘겨요.`}
          tabIndex={0}
          onKeyDown={onKeyDown}
          onPointerDown={onPointerDown}
          onPointerUp={onPointerUp}
        >
          {past.map((trip, tripIndex) => {
            const pos = (tripIndex - current + count) % count;
            const front = pos === 0;
            const photoCount = photos.filter((photo) => photo.tripId === trip.id).length;
            return (
              <article key={trip.id} className={styles.stackCard} data-pos={pos <= 3 ? pos : 'hidden'} aria-hidden={!front} onClick={front ? undefined : () => setIndex((value) => value + pos)}>
                <Cover src={stackCoverRef(trip, photos)} seed={trip.name} priority={front} sizes={front ? PAST_FRONT_SIZES : undefined} />
                <div className={styles.stackScrim} />
                {front ? (
                  <>
                    <div className={styles.stackTop}>
                      <div className={styles.stackTitleBox}>
                        <h3 className={`display ${styles.stackPlace}`}>{tripTitlePlace(trip)}</h3>
                        <p className={styles.stackDate}>{formatRange(trip.startDate, trip.endDate)}</p>
                      </div>
                      <IconLink to={`/diary?trip=${trip.id}`} icon={ArrowUpRight} label={`${trip.name} 다이어리 열기`} variant="photo" size="sm" />
                    </div>
                    <div className={styles.stackTags}>
                      {tripTags(trip, photoCount, planVsActualLabel(planVsActual(trip, photos))).map((tag) => (
                        <Chip key={tag} variant="photo">
                          {tag}
                        </Chip>
                      ))}
                    </div>
                  </>
                ) : null}
              </article>
            );
          })}
          {count > 1 ? (
            <div className={styles.stackNav}>
              <IconButton icon={ChevronLeft} label="이전 여행" size="sm" onClick={() => go(-1)} />
              <IconButton icon={ChevronRight} label="다음 여행" size="sm" onClick={() => go(1)} />
            </div>
          ) : null}
        </div>
      )}
    </Card>
  );
}
