import { Link } from 'react-router';
import { BookOpen, MapPinned, Settings, Trash2 } from 'lucide-react';
import { useNow, usePhotos, useTrips } from '@/data/hooks';
import { countDays, formatDday, formatRange, formatTimeKo, zonedNow } from '@/domain/date';
import { isFramePlace } from '@/domain/dayPlan';
import { placeById, scheduleForDate, selectHome, tripDayNumber, tripTitlePlace, tripToday, visitedScheduleItems } from '@/domain/trip';
import type { Trip } from '@/domain/types';
import { Button, Card, IconLink, LinkButton, PhotoCover, type StatItem, StatusPill, Timeline, type TimelineItem } from '@/ui';
import { useFlag } from '@/parts';
import { NEXT_MEDIA_SIZES, SuggestionCard, useCitySamplePhoto, useRemoveSamples } from './nextTripCommon';
import { useCompactHome } from './compact';
import { useNarrow } from './useNarrow';
import styles from './home.module.css';
import { SharedTripChipFor } from '@/features/collab/chips';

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
      // 지금 하는 일정은 "지금" + 계획/다녀옴 (옛 디자인과 같은 규칙, PRD AC-ID1-4)
      aside: (
        <span className={styles.todayPills}>
          {now ? <StatusPill tone="lime">지금</StatusPill> : null}
          {visited.has(item.id) ? <StatusPill tone="pink">다녀옴</StatusPill> : <StatusPill>계획</StatusPill>}
        </span>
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

/** ③ 다음 여행(새 디자인): 사진 표지 + 숫자 요약 + 첫날 일정. 여행 중이면 오늘 일정 시간표, 여행이 없으면 이번 달 추천 도시. */
export function NextTripCardTripi() {
  const showFirstDay = useFlag('home.firstDay');
  const compact = useCompactHome();
  const narrow = useNarrow();
  const dense = compact && narrow;
  const removeSamples = useRemoveSamples();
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
            {useSample ? ` · 샘플 사진: ${sample.name}` : ''}
          </>
        }
        badge={
          <span className={styles.nextBadges}>
            {trip.isSample ? <StatusPill>체험용 샘플</StatusPill> : null}
            {dday ? <StatusPill tone="lime">{dday}</StatusPill> : null}
            <SharedTripChipFor tripId={trip.id} />
          </span>
        }
        actions={<IconLink to={`/trips/${trip.id}/edit`} icon={Settings} label="여행 설정" size="sm" variant="photo" />}
        stats={stats}
      />
      {showFirstDay ? (
      <div className={styles.nextPlan}>
        <p className={styles.nextPlanHead}>
          <span>첫날 일정</span>
          {firstDay.length > 3 ? <Link to={planHref} className={styles.nextMore}>{`+${firstDay.length - 3}개 더`}</Link> : null}
        </p>
        <Timeline items={firstRows} label="첫날 일정" dense={dense} emptyText="아직 일정이 없어요. 장소를 담아 볼까요?" />
      </div>
      ) : null}
      {trip.isSample ? (
        // 샘플은 내 여행에 세지 않아요. 새 여행 만들기는 홈 맨 위 "내 여행 만들기"가 맡아서 여기엔 지우기만 둬요 (PR #42)
        <div className={styles.sampleActions}>
          <span className={styles.sampleNote}>체험용 샘플이라 내 여행에는 세지 않아요</span>
          <Button size="sm" variant="quiet" icon={Trash2} onClick={removeSamples}>
            샘플 지우기
          </Button>
        </div>
      ) : null}
    </Card>
  );
}
