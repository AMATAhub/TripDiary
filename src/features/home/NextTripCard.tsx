import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { BookOpen, MapPinned, Plus, Settings, Trash2 } from 'lucide-react';
import { useNow, usePhotos, useStore, useTrips } from '@/data/hooks';
import { countDays, dateInTimeZone, deviceTimeZone, formatDday, formatRange, formatTimeKo, parseDate, zonedNow } from '@/domain/date';
import { isFramePlace } from '@/domain/dayPlan';
import { pickGuide } from '@/domain/destinations';
import { placeById, routePoints, scheduleForDate, selectHome, topPlaces, tripDayNumber, tripTitlePlace, tripToday, visitedScheduleItems } from '@/domain/trip';
import type { Trip } from '@/domain/types';
import { Button, Card, Chip, Cover, IconLink, LinkButton, RouteMap, cx, useToast } from '@/ui';
import styles from './home.module.css';
import { SharedTripChipFor } from '@/features/collab/chips';

/**
 * 다음 여행 카드 사진 칸의 그려질 너비(object-fit: cover라 "높이 × 1.5"와 너비 중 큰 쪽): 390~412px 화면에서 약 180×182px → 270px.
 * 이 사진이 홈 첫 화면의 우선순위 사진(LCP 후보)이에요 → 바로, 높은 우선순위로 받아요 (src/app/lcpHint.ts FIRST_RUN_HINTS['/']와 같은 sizes).
 * 홈의 우선순위 사진은 이 한 장이에요(둘이면 첫 화면에서 대역폭을 나눠 써서 LCP가 늦어져요).
 */
export const NEXT_MEDIA_SIZES = '(max-width: 767px) 270px, 250px';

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

/** 체험용 샘플 지우기 (설정 › 화면·데이터의 '샘플 여행 지우기'와 같은 동작, 되돌리기 가능) */
function useRemoveSamples(): () => void {
  const store = useStore();
  const toast = useToast();
  return () => {
    const samples = store.getState().trips.filter((trip) => trip.isSample);
    const undos = samples.map((trip) => store.removeTrip(trip.id));
    const before = store.getState().preferences.sampleDismissed;
    store.updatePreferences((p) => ({ ...p, sampleDismissed: true }));
    toast.undo('체험용 샘플을 지웠어요. 내 여행은 그대로예요.', () => {
      undos.forEach((undo) => undo());
      store.updatePreferences((p) => ({ ...p, sampleDismissed: before }));
    });
  };
}

/** 샘플 카드 바로 아래: 샘플 지우기 · 내 여행 만들기 */
function SampleActions() {
  const removeSamples = useRemoveSamples();
  return (
    <div className={styles.sampleActions}>
      <Button size="sm" variant="quiet" icon={Trash2} onClick={removeSamples}>
        샘플 지우기
      </Button>
      <LinkButton to="/trips/new" size="sm" variant="primary" icon={Plus}>
        내 여행 만들기
      </LinkButton>
    </div>
  );
}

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
          {today.m}월에 가기 좋아요 · 추천 {guide.days}일 · 날짜는 다음 화면에서 선택해요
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
          {guide.city} 여행 만들기
        </Button>
      </div>
    </Card>
  );
}

/** ③ 다음 여행. 여행 중이면 "오늘 일정" 카드로, 여행이 없으면 이번 달 추천 도시로 바뀌어요. */
export function NextTripCard() {
  const trips = useTrips();
  const now = useNow();
  const navigate = useNavigate();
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
  const places = topPlaces(trip, 3);
  const points = routePoints(trip).slice(0, 6);
  const nights = countDays(trip.startDate, trip.endDate) - 1;
  const useSample = !ownImage && !!sample;
  const captionTitle = useSample ? sample.name : trip.lodging?.name || firstPlace?.name || trip.name;
  const planHref = `/plan?trip=${trip.id}`;
  const captionSub = useSample ? '샘플 사진' : trip.lodging?.name ?(nights > 0 ? `${nights}박` : '당일') : firstPlace ? '첫날 첫 일정' : `${nights > 0 ? `${nights}박 ${nights + 1}일` : '당일'}`;

  return (
    <Card variant="strong" labelledBy="home-next">
      <div className={styles.nextHead}>
        <div className={styles.nextTitleRow}>
          <h2 className={`display ${styles.nextPlace}`} id="home-next">
            <Link to={planHref} className={styles.nextLink}>
              {tripTitlePlace(trip)}
            </Link>
          </h2>
          {trip.isSample ? <span className={styles.sampleChip}>체험용 샘플</span> : null}
          {dday ? <span className={styles.dday}>{dday}</span> : null}
          <SharedTripChipFor tripId={trip.id} />
        </div>
        <IconLink to={`/trips/${trip.id}/edit`} icon={Settings} label="여행 설정" size="sm" />
      </div>
      <p className={styles.nextMeta}>
        {formatRange(trip.startDate, trip.endDate)}
        {trip.budget ? ` · ${won(trip.budget)}` : ''}
        {trip.isSample ? ' · 내 여행에는 세지 않아요' : ''}
      </p>
      {trip.isSample ? <SampleActions /> : null}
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
      {/* 경로 미리보기 → 담은 장소(지도), 사진 → 여행 계획으로 가요 */}
      <div className={styles.nextMedia}>
        {/* 지도 안의 "원래 크기" 버튼과 겹치지 않게 링크 대신 클릭으로 열어요(키보드는 제목 링크로) */}
        <div className={cx(styles.mediaBox, styles.mediaLink)} onClick={(event) => !(event.target as HTMLElement).closest('button') && navigate(planHref)}>
          <RouteMap points={points} label={`${trip.name} 경로 미리보기, 장소 ${points.length}곳`} />
        </div>
        <Link
          to={planHref}
          className={cx(styles.mediaBox, styles.mediaLink)}
          title={`${trip.name} 여행 계획 열기${useSample && sample.credit ? ` · 샘플 사진: ${sample.credit.author} (${sample.credit.license}, 위키미디어 공용)` : ''}`}
        >
          <Cover src={ownImage ?? sample?.image} seed={captionTitle} sizes={NEXT_MEDIA_SIZES} priority />
          <p className={styles.caption}>
            {captionTitle}
            <span className={styles.captionSub}>{captionSub}</span>
          </p>
        </Link>
      </div>
    </Card>
  );
}
