import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { BookOpen, MapPinned, Settings } from 'lucide-react';
import { useNow, usePhotos, useTrips } from '@/data/hooks';
import { countDays, dateInTimeZone, deviceTimeZone, formatDday, formatRange, formatTimeKo, parseDate, zonedNow } from '@/domain/date';
import { isFramePlace } from '@/domain/dayPlan';
import { pickGuide } from '@/domain/destinations';
import { placeById, scheduleForDate, selectHome, tripDayNumber, tripTitlePlace, tripToday, visitedScheduleItems } from '@/domain/trip';
import type { Trip } from '@/domain/types';
import { Button, Card, Chip, Cover, IconLink, LinkButton, PhotoCover, RouteMap, type StatItem, StatusPill, Timeline, type TimelineItem, cx } from '@/ui';
import styles from './home.module.css';
import { SharedTripChipFor } from '@/features/collab/chips';

/**
 * 다음 여행 카드 사진 표지의 그려질 너비: 모바일은 화면 폭(카드 여백 뺀 값), 태블릿은 반, 데스크톱은 홈 격자 4칸쯤.
 * 이 사진이 홈 첫 화면의 우선순위 사진(LCP 후보)이에요 → 바로, 높은 우선순위로 받아요 (src/app/lcpHint.ts FIRST_RUN_HINTS['/']와 같은 sizes).
 * 홈의 우선순위 사진은 이 한 장이에요(둘이면 첫 화면에서 대역폭을 나눠 써서 LCP가 늦어져요).
 */
export const NEXT_MEDIA_SIZES = '(max-width: 767px) calc(100vw - 28px), (max-width: 1199px) 50vw, 30vw';

type SamplePhoto = { image: string; name: string; credit: { author: string; license: string } | null };

/**
 * 여행에 사진이 없을 때 쓰는 여행지 샘플 사진(일정 샘플 장소 사진). 샘플 목록은 커서 필요할 때만 따로 불러요(첫 화면 코드에 넣지 않아요).
 */
function useCitySamplePhoto(city: string | undefined, needed: boolean): SamplePhoto | null {
  const [photo, setPhoto] = useState<SamplePhoto | null>(null);
  useEffect(() => {
    if (!needed || !city) {
      setPhoto(null);
      return undefined;
    }
    let alive = true;
    void import('@/platform/citySamples').then(
      ({ citySamplePhoto }) => alive && setPhoto(citySamplePhoto(city)),
      () => alive && setPhoto(null),
    );
    return () => {
      alive = false;
    };
  }, [city, needed]);
  return photo;
}

/** 예산을 짧게: 864,000원 → 86만원 */
function budgetShort(value: number): { value: string; unit: string } {
  if (value >= 10000) return { value: Math.round(value / 10000).toLocaleString('ko-KR'), unit: '만원' };
  return { value: value.toLocaleString('ko-KR'), unit: '원' };
}

function TodayCard({ trip, now }: { trip: Trip; now: Date }) {
  const today = tripToday(trip, now);
  const nowTime = zonedNow(now, trip.timezone).time;
  const items = scheduleForDate(trip, today);
  const day = tripDayNumber(trip, today);
  const currentIndex = items.findIndex((item) => item.end >= nowTime);
  // 다녀옴/계획 칩 (PRD AC-ID1-4): 다이어리 타임라인과 같은 규칙으로 방문 기록·사진을 봐요
  const photos = usePhotos(trip.id);
  const visited = visitedScheduleItems(trip, today, photos);
  const rows: TimelineItem[] = items.map((item, index) => {
    const now = index === currentIndex && !visited.has(item.id);
    return {
      id: item.id,
      time: item.start,
      title: placeById(trip, item.placeId)?.name ?? '장소',
      current: index === currentIndex,
      aside: visited.has(item.id) ? (
        <StatusPill tone="pink">다녀옴</StatusPill>
      ) : now ? (
        <StatusPill tone="lime">지금</StatusPill>
      ) : (
        <StatusPill>계획</StatusPill>
      ),
    };
  });
  return (
    <Card variant="strong" labelledBy="home-next" className={styles.nextCard}>
      <div className={styles.nextHead}>
        <div className={styles.nextTitleRow}>
          <h2 className={`display ${styles.nextPlace}`} id="home-next">
            {tripTitlePlace(trip)}
          </h2>
          <StatusPill tone="lime">여행 {day}일 차</StatusPill>
        </div>
        <IconLink to={`/trips/${trip.id}/edit`} icon={Settings} label="여행 설정" size="sm" />
      </div>
      <p className={styles.nextMeta}>오늘 일정 · {items.length > 0 ? `${items.length}곳` : '비어 있어요'} · 현지 {formatTimeKo(nowTime)}</p>
      <div className={styles.todayScroll}>
        <Timeline items={rows} label="오늘 일정" emptyText="오늘은 정해 둔 일정이 없어요. 장소를 담아 볼까요?" />
      </div>
      <div className={styles.todayActions}>
        <LinkButton to={`/plan?trip=${trip.id}&date=${today}`} size="sm" icon={MapPinned}>
          일정 보기
        </LinkButton>
        <LinkButton to={`/diary?trip=${trip.id}&date=${today}`} size="sm" variant="primary" icon={BookOpen}>
          오늘 기록하기
        </LinkButton>
      </div>
    </Card>
  );
}

function SuggestionCard({ now }: { now: Date }) {
  const navigate = useNavigate();
  const today = parseDate(dateInTimeZone(now, deviceTimeZone()));
  const guide = pickGuide(today.m, today.d);
  if (!guide) return null;
  return (
    <Card variant="strong" labelledBy="home-next">
      <div className={styles.dim}>
        <div className={styles.nextHead}>
          <h2 className={`display ${styles.nextPlace}`} id="home-next">
            {guide.city}, {guide.country}
          </h2>
        </div>
        <p className={styles.nextMeta}>
          {today.m}월에 가기 좋아요 · 추천 {guide.days}일 · 샘플 정보
        </p>
        <div className={styles.nextRow}>
          <div className={styles.tags} style={{ justifyContent: 'flex-start' }}>
            {guide.tags.map((tag) => (
              <Chip key={tag}>{tag}</Chip>
            ))}
          </div>
        </div>
      </div>
      <div className={styles.nextMedia} style={{ position: 'relative' }}>
        <div className={cx(styles.mediaBox, styles.dim)}>
          <RouteMap points={[{ name: guide.city, lat: guide.lat, lng: guide.lng }]} label={`${guide.city} 위치`} />
        </div>
        <div className={cx(styles.mediaBox, styles.dim)}>
          <Cover src={guide.image} seed={guide.city} sizes={NEXT_MEDIA_SIZES} priority />
          <p className={styles.caption}>
            {guide.summary}
          </p>
        </div>
        <Button variant="primary" className={styles.suggestCta} onClick={() => navigate(`/trips/new?city=${encodeURIComponent(guide.city)}`)}>
          이곳으로 계획
        </Button>
      </div>
    </Card>
  );
}

/** ③ 다음 여행. 여행 중이면 "오늘 일정" 카드로, 여행이 없으면 이번 달 추천 도시로 바뀌어요. */
export function NextTripCard() {
  const trips = useTrips();
  const now = useNow();
  const { ongoing, next } = selectHome(trips, now);
  // 항공편·빠른 채우기(식사·이동 등)는 일정 뼈대라 사진·이름으로 쓰지 않아요
  const firstPlace = next?.places.find((place) => place.category !== '숙소' && !isFramePlace(place));
  const ownImage = next ? (next.lodging?.image ?? firstPlace?.image ?? next.cover) : undefined;
  const sample = useCitySamplePhoto(next?.destinations[0]?.city, !!next && !ownImage);
  if (ongoing) return <TodayCard trip={ongoing} now={now} />;
  if (!next) return <SuggestionCard now={now} />;

  const trip = next;
  const today = tripToday(trip, now);
  const dday = formatDday(today, trip.startDate);
  const nights = countDays(trip.startDate, trip.endDate) - 1;
  const useSample = !ownImage && !!sample;
  const photoName = useSample ? sample.name : trip.lodging?.name || firstPlace?.name || trip.name;
  const planHref = `/plan?trip=${trip.id}`;
  const placeCount = trip.places.filter((place) => !isFramePlace(place)).length;
  // 첫날 일정 3개: "다음에 할 일"을 홈 첫 화면에서 바로 봐요
  const firstDay = scheduleForDate(trip, trip.startDate);
  const firstRows: TimelineItem[] = firstDay.slice(0, 3).map((item) => {
    const place = placeById(trip, item.placeId);
    return { id: item.id, time: item.start, title: place?.name ?? '장소', sub: place?.category, to: `${planHref}&date=${trip.startDate}` };
  });
  const stats: StatItem[] = [
    { label: '기간', value: nights > 0 ? `${nights}박${nights + 1}일` : '당일' },
    { label: '일정', value: trip.schedule.length, unit: '개' },
    { label: '장소', value: placeCount, unit: '곳' },
    trip.budget ? { label: '예산', value: budgetShort(trip.budget).value, unit: budgetShort(trip.budget).unit } : { label: '동행', value: trip.companions.length + 1, unit: '명' },
  ];

  return (
    <Card variant="strong" flush labelledBy="home-next" className={styles.nextCard}>
      <PhotoCover
        className={styles.nextCover}
        src={ownImage ?? sample?.image}
        seed={photoName}
        title={tripTitlePlace(trip)}
        headingId="home-next"
        to={planHref}
        linkTitle={`${trip.name} 여행 계획 열기${useSample && sample.credit ? ` · 샘플 사진: ${sample.credit.author} (${sample.credit.license}, 위키미디어 공용)` : ''}`}
        priority
        sizes={NEXT_MEDIA_SIZES}
        sub={
          <>
            {formatRange(trip.startDate, trip.endDate)}
            {trip.isSample ? ' · 샘플 여행' : ''}
            {useSample ? ` · 샘플 사진: ${sample.name}` : ''}
          </>
        }
        badge={
          <span className={styles.nextBadges}>
            {dday ? <StatusPill tone="lime">{dday}</StatusPill> : null}
            <SharedTripChipFor tripId={trip.id} />
          </span>
        }
        actions={<IconLink to={`/trips/${trip.id}/edit`} icon={Settings} label="여행 설정" size="sm" variant="photo" />}
        stats={stats}
      />
      <div className={styles.nextPlan}>
        <p className={styles.nextPlanHead}>
          <span>첫날 일정</span>
          {firstDay.length > 3 ? <Link to={planHref} className={styles.nextMore}>{`+${firstDay.length - 3}개 더`}</Link> : null}
        </p>
        <Timeline items={firstRows} label="첫날 일정" emptyText="아직 일정이 없어요. 장소를 담아 볼까요?" />
      </div>
    </Card>
  );
}
