import { useNavigate } from 'react-router';
import { BookOpen, MapPinned, Settings } from 'lucide-react';
import { useNow, usePhotos, useTrips } from '@/data/hooks';
import { countDays, dateInTimeZone, deviceTimeZone, formatDday, formatRange, formatTimeKo, parseDate, zonedNow } from '@/domain/date';
import { pickGuide } from '@/domain/destinations';
import { placeById, routePoints, scheduleForDate, selectHome, topPlaces, tripDayNumber, tripTitlePlace, tripToday, visitedScheduleItems } from '@/domain/trip';
import type { Trip } from '@/domain/types';
import { Button, Card, Chip, Cover, IconLink, LinkButton, RouteMap, cx } from '@/ui';
import styles from './home.module.css';

/**
 * 다음 여행 카드 사진 칸의 그려질 너비(object-fit: cover라 "높이 × 1.5"와 너비 중 큰 쪽): 390~412px 화면에서 약 180×182px → 270px.
 * 첫 화면의 가장 큰 사진(LCP)은 사진 카드(PhotoReelCard)라서 이 사진은 우선순위 없이, 그 사진을 칠한 뒤에 받아요
 * (우선순위 사진이 둘이면 첫 화면에서 대역폭을 나눠 써서 LCP가 늦어져요).
 */
export const NEXT_MEDIA_SIZES = '(max-width: 767px) 270px, 250px';

const won = (value: number) => `₩${value.toLocaleString('ko-KR')}`;

function TodayCard({ trip, now }: { trip: Trip; now: Date }) {
  const today = tripToday(trip, now);
  const nowTime = zonedNow(now, trip.timezone).time;
  const items = scheduleForDate(trip, today);
  const day = tripDayNumber(trip, today);
  const currentIndex = items.findIndex((item) => item.end >= nowTime);
  // 다녀옴/계획 칩 (PRD AC-ID1-4): 다이어리 타임라인과 같은 규칙으로 방문 기록·사진을 봐요
  const photos = usePhotos(trip.id);
  const visited = visitedScheduleItems(trip, today, photos);
  return (
    <Card variant="strong" labelledBy="home-next">
      <div className={styles.nextHead}>
        <div className={styles.nextTitleRow}>
          <h2 className={`display ${styles.nextPlace}`} id="home-next">
            {tripTitlePlace(trip)}
          </h2>
          <span className={styles.dday}>여행 {day}일 차</span>
        </div>
        <IconLink to={`/trips/${trip.id}/edit`} icon={Settings} label="여행 설정" size="sm" />
      </div>
      <p className={styles.nextMeta}>오늘 일정 · {items.length > 0 ? `${items.length}곳` : '비어 있어요'} · 현지 {formatTimeKo(nowTime)}</p>
      <ol className={styles.todayList} aria-label="오늘 일정">
        {items.map((item, index) => (
          <li key={item.id} className={cx(styles.todayItem, index === currentIndex && styles.todayItemNow)}>
            <span className={styles.todayTime}>{item.start}</span>
            <span className={styles.todayName}>{placeById(trip, item.placeId)?.name ?? '장소'}</span>
            {index === currentIndex && !visited.has(item.id) ? <Chip variant="lime">지금</Chip> : null}
            {visited.has(item.id) ? (
              <Chip variant="pink" className={styles.todayStatus}>
                다녀옴
              </Chip>
            ) : (
              <Chip className={cx(styles.todayStatus, styles.todayPlanned)}>계획</Chip>
            )}
          </li>
        ))}
        {items.length === 0 ? <li className={styles.todayItem}>오늘은 정해 둔 일정이 없어요. 가고 싶은 곳을 담아 볼까요?</li> : null}
      </ol>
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
          <Cover src={guide.image} seed={guide.city} sizes={NEXT_MEDIA_SIZES} />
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
  if (ongoing) return <TodayCard trip={ongoing} now={now} />;
  if (!next) return <SuggestionCard now={now} />;

  const trip = next;
  const today = tripToday(trip, now);
  const dday = formatDday(today, trip.startDate);
  const places = topPlaces(trip, 3);
  const points = routePoints(trip).slice(0, 6);
  const nights = countDays(trip.startDate, trip.endDate) - 1;
  const firstPlace = trip.places.find((place) => place.category !== '숙소');
  const captionTitle = trip.lodging?.name || firstPlace?.name || trip.name;
  const captionSub = trip.lodging?.name ? (nights > 0 ? `${nights}박` : '당일') : firstPlace ? '첫날 첫 일정' : `${nights > 0 ? `${nights}박 ${nights + 1}일` : '당일'}`;

  return (
    <Card variant="strong" labelledBy="home-next">
      <div className={styles.nextHead}>
        <div className={styles.nextTitleRow}>
          <h2 className={`display ${styles.nextPlace}`} id="home-next">
            {tripTitlePlace(trip)}
          </h2>
          {dday ? <span className={styles.dday}>{dday}</span> : null}
        </div>
        <IconLink to={`/trips/${trip.id}/edit`} icon={Settings} label="여행 설정" size="sm" />
      </div>
      <p className={styles.nextMeta}>
        {formatRange(trip.startDate, trip.endDate)}
        {trip.budget ? ` · ${won(trip.budget)}` : ''}
        {trip.isSample ? ' · 샘플 여행' : ''}
      </p>
      <div className={styles.nextRow}>
        {trip.companions.length > 0 ? (
          <div className={styles.avatars} role="img" aria-label={`동행 ${trip.companions.map((companion) => companion.name).join(', ')}`}>
            {trip.companions.slice(0, 3).map((companion) => (
              <span key={companion.name} className={styles.avatar} aria-hidden="true">
                {companion.name.slice(0, 1)}
              </span>
            ))}
          </div>
        ) : null}
        <div className={styles.tags}>
          {places.map((place) => (
            <Chip key={place.id} to={`/plan?trip=${trip.id}`}>
              {place.name}
            </Chip>
          ))}
          {places.length === 0 ? (
            <Chip variant="dashed" to={`/plan?trip=${trip.id}`}>
              가고 싶은 곳 담기
            </Chip>
          ) : null}
        </div>
      </div>
      <div className={styles.nextMedia}>
        <div className={styles.mediaBox}>
          <RouteMap points={points} label={`${trip.name} 경로 미리보기, 장소 ${points.length}곳`} />
        </div>
        <div className={styles.mediaBox}>
          <Cover src={trip.lodging?.image ?? firstPlace?.image ?? trip.cover} seed={captionTitle} sizes={NEXT_MEDIA_SIZES} />
          <p className={styles.caption}>
            {captionTitle}
            <span className={styles.captionSub}>{captionSub}</span>
          </p>
        </div>
      </div>
    </Card>
  );
}
