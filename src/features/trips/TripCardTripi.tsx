import { memo, useEffect } from 'react';
import { Link } from 'react-router';
import { ChevronRight, PenLine } from 'lucide-react';
import { useTripAccess } from '@/data/hooks';
import { countDays, formatDayNumber, formatRangeShort } from '@/domain/date';
import { isFramePlace } from '@/domain/dayPlan';
import { tripDayNumber, tripToday } from '@/domain/trip';
import { TRIP_STATUS_LABEL, type Trip, type TripStatus } from '@/domain/types';
import { Card, Cover, Icon, LinkButton, StatusPill, cx } from '@/ui';
import { SharedTripChip, TripOwnerLine } from '@/features/collab/chips';
import { ShelfMenu } from '@/features/diary/ShelfMenu';
import { OriginLink } from '@/features/shared/OriginLink';
import { sampleCreditText, useTripCover } from '@/features/shared/cityCover';
import styles from './trips.module.css';

interface Props {
  trip: Trip;
  status: TripStatus;
  now: Date;
  onArchive: (trip: Trip) => void;
  onRemove: (trip: Trip) => void;
  /** 사용자가 고른 표지가 없을 때 쓸 첫 사진 (`photo:<id>`) */
  photoCover?: string;
  /** 예정 여행의 D-day ("D-12") */
  dday?: string | null;
  /** "계획 N곳 · 다녀옴 M곳" (PRD AC-ID1-3). 계획도 기록도 없으면 없음. 새 카드는 여행 중일 때만 보여요 */
  progress?: string | null;
  /** 좁은 화면의 두 번째 카드부터: 한 줄 목록 + 준비 막대 */
  row?: boolean;
  /** 목록에서 가장 가까운 예정 여행: D-day를 연두로 강조해요 */
  lead?: boolean;
  /** 다이어리 등에서 `?trip=`으로 찾아온 여행: 그 카드로 스크롤해요 */
  focused?: boolean;
}

/** 준비율: 준비물 체크 비율(준비물이 없으면 없음) */
function readiness(trip: Trip): number | null {
  const items = trip.packing ?? [];
  if (items.length === 0) return null;
  return Math.round((items.filter((item) => item.done).length / items.length) * 100);
}

/** 상태 알약: 예정은 D-day(가장 가까운 여행만 연두), 여행 중은 N일 차, 보관은 글자 */
function StatusBadge({ trip, status, now, dday, lead }: { trip: Trip; status: TripStatus; now: Date; dday?: string | null; lead: boolean }) {
  if (status === 'ongoing') {
    const day = tripDayNumber(trip, tripToday(trip, now));
    return <StatusPill tone="pink">여행 중{day ? ` · ${formatDayNumber(day)}` : ''}</StatusPill>;
  }
  if (status === 'upcoming' && dday) return <StatusPill tone={lead ? 'lime' : 'chip'}>{dday}</StatusPill>;
  return <StatusPill tone="chip">{TRIP_STATUS_LABEL[status]}</StatusPill>;
}

/**
 * 내 여행 카드(새 디자인, 조각 trips.list): 사진 표지 위 D-day·손글씨 이름, 아래 숫자 세 개(기간·일정·준비)와 "일정 보기".
 * 카드마다 있던 버튼(수정·공유·보관·삭제)은 ⋯ 메뉴로 모았어요(다이어리 책장과 같은 메뉴). 카드를 누르면 일정으로 가요.
 */
export const TripCardTripi = memo(function TripCardTripi({ trip, status, now, onArchive, onRemove, photoCover, dday, progress, row, lead = false, focused }: Props) {
  const access = useTripAccess(trip.id);
  const titleId = `trip-${trip.id}`;
  const planTo = `/plan?trip=${trip.id}`;
  // 고른 표지·내 사진·장소 사진이 하나도 없으면 여행지 사진(플래그 trip.cityCover), 그것도 없으면 자체 그림
  const { src: cover, sample } = useTripCover(trip, trip.cover ?? photoCover ?? trip.places.find((item) => item.image)?.image, row ? 'thumb' : 'large');
  const credit = sample ? sampleCreditText(sample) : undefined;
  const nights = countDays(trip.startDate, trip.endDate) - 1;
  const placeCount = trip.places.filter((place) => !isFramePlace(place)).length;
  const ready = readiness(trip);
  const range = formatRangeShort(trip.startDate, trip.endDate);
  const city = trip.destinations.map((destination) => destination.city).join(' · ');
  const ongoing = status === 'ongoing';

  useEffect(() => {
    if (!focused) return;
    document.getElementById(titleId)?.closest('li')?.scrollIntoView({ block: 'center' });
  }, [focused, titleId]);

  // 카드 아래 한 줄 상태: 샘플·같이 편집 중이 아니면 고른 동행(혼자·친구…)을 보여요. 없으면 비워요(지어내지 않아요)
  const who = [trip.isSample ? '샘플 여행' : null, access.shared ? '같이 편집 중' : null].filter(Boolean).join(' · ') || trip.companionStyle;
  // 계획 대비 다녀온 곳(계획 N곳 · 다녀옴 M곳, PRD AC-ID1-3)은 모든 카드에 보여요
  const visitLine = progress;

  if (row) {
    return (
      <li className={cx(styles.tItem, focused && styles.cardFocused)}>
        <Card as="article" flush labelledBy={titleId} className={styles.tRow}>
          <Link to={planTo} className={styles.tRowLink} title={credit}>
            <Cover src={cover} seed={trip.name} variant="thumb" className={styles.tRowThumb} />
            <div className={styles.tRowText}>
              <h3 className={styles.tRowName} id={titleId}>
                {trip.name}
              </h3>
              <span className={styles.tRowSub}>
                {range}
                {city ? ` · ${city}` : ''}
                {visitLine ? ` · ${visitLine}` : who ? ` · ${who}` : ''}
              </span>
              {ready !== null ? (
                <span className={styles.tBar} role="img" aria-label={`준비 ${ready}%`}>
                  <i style={{ width: `${ready}%` }} />
                </span>
              ) : null}
            </div>
            <StatusBadge trip={trip} status={status} now={now} dday={dday} lead={false} />
          </Link>
        </Card>
        <ShelfMenu trip={trip} onArchive={onArchive} onRemove={onRemove} />
      </li>
    );
  }

  return (
    <li className={cx(styles.tItem, focused && styles.cardFocused)}>
      <Card as="article" flush labelledBy={titleId} className={cx(styles.tCard, trip.archived && styles.cardArchived)}>
        <div className={styles.tPhoto}>
          <Cover src={cover} seed={trip.name} className={styles.tPhotoImg} sizes="(max-width: 767px) calc(100vw - 28px), 33vw" />
          <span className={styles.scrim} aria-hidden="true" />
          <span className={styles.tBadges}>
            <StatusBadge trip={trip} status={status} now={now} dday={dday} lead={lead} />
            <SharedTripChip shared={access.shared} variant="photo" />
          </span>
          <h3 className={cx('display', styles.tName)} id={titleId}>
            {trip.name}
          </h3>
          {/* 내 사진으로 오해하지 않게 샘플 사진이라고 글자로 알려요 */}
          {sample ? <span className={styles.tSample}>샘플 사진 · {sample.name}</span> : null}
          {/* 사진 전체를 누르는 자리: 이름은 제목에서 받아요(배지 글자가 이름에 섞이지 않게 링크 안에 글자를 두지 않아요) */}
          <Link to={planTo} className={styles.tPhotoHit} aria-labelledby={titleId} title={credit} />
        </div>
        <div className={styles.tMeta}>
          <dl className={styles.tStats}>
            <div>
              <dt>{nights > 0 ? `${nights}박 ${nights + 1}일` : '당일'}</dt>
              <dd>{range}</dd>
            </div>
            <div>
              <dt>일정</dt>
              <dd>{trip.schedule.length}개</dd>
            </div>
            <div>
              <dt>{ready !== null ? '준비' : '장소'}</dt>
              <dd>{ready !== null ? `${ready}%` : `${placeCount}곳`}</dd>
            </div>
          </dl>
          <Link to={planTo} className={styles.tGo} aria-label={`${trip.name} 일정 보기`}>
            일정 보기
            <Icon icon={ChevronRight} size={14} />
          </Link>
        </div>
        {ongoing ? (
          <div className={styles.tToday}>
            <LinkButton to={`/diary?trip=${trip.id}&date=${tripToday(trip, now)}`} size="sm" icon={PenLine}>
              오늘 기록하기
            </LinkButton>
          </div>
        ) : null}
        {visitLine || who || access.role !== 'owner' || trip.origin ? (
          <div className={styles.tWho}>
            {visitLine ? <span>{visitLine}</span> : null}
            {who ? <span>{who}</span> : null}
            {access.role !== 'owner' ? <TripOwnerLine tripId={trip.id} inline /> : null}
            {trip.origin ? <OriginLink origin={trip.origin} linkClassName={styles.originLink} /> : null}
          </div>
        ) : null}
      </Card>
      <ShelfMenu trip={trip} onArchive={onArchive} onRemove={onRemove} />
    </li>
  );
});
