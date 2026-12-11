import { CalendarDays, Clock3, Pencil } from 'lucide-react';
import { countDays, deviceTimeZone, formatNights, formatRange, formatTimeKo, timeDifferenceText, zonedNow } from '@/domain/date';
import { isFramePlace } from '@/domain/dayPlan';
import { tripStatus } from '@/domain/trip';
import { TRIP_STATUS_LABEL, type Trip } from '@/domain/types';
import { Card, Chip, Icon, LinkButton, PhotoCover, type StatItem, StatusPill } from '@/ui';
import styles from './plan.module.css';
import { OriginLink } from '@/features/shared/OriginLink';
import { CollabButton } from '@/features/collab/CollabButton';
import { LastChangeLine, RealtimeChip, TripOwnerLine } from '@/features/collab/chips';
import { TripConflictNote } from '@/features/collab/TripConflictNote';
import { DeleteTripButton } from './DeleteTripButton';
import { SaveTripButton } from './SaveTripButton';
import { TripSummaryClassic } from './TripSummaryClassic';
import { skinned } from '@/parts';

/**
 * 어느 여행인지 사진 표지 한 장으로: 여행 이름 · 상태 · 기간 · 도시, 숫자 요약(기간·일정·장소·현지 시각),
 * 그 아래 날짜 바꾸기·시차 칩과 설정 버튼 (새 UI, src/ui/tripi.tsx)
 */
function TripSummaryTripi({ trip, now, quietSave }: { trip: Trip; now: Date; /** 떠 있는 분홍 버튼이 있으면 "변경 저장"은 흰 버튼 */ quietSave?: boolean }) {
  const status = tripStatus(trip, now);
  const home = deviceTimeZone();
  const places = trip.destinations.map((destination) => (destination.country && destination.country !== destination.city ? `${destination.city} · ${destination.country}` : destination.city));
  const nights = countDays(trip.startDate, trip.endDate) - 1;
  const placeCount = trip.places.filter((place) => !isFramePlace(place)).length;
  const localTime = formatTimeKo(zonedNow(now, trip.timezone).time);
  const stats: StatItem[] = [
    { label: '기간', value: nights > 0 ? `${nights}박${nights + 1}일` : '당일' },
    { label: '일정', value: trip.schedule.length, unit: '개' },
    { label: '장소', value: placeCount, unit: '곳' },
    { label: '현지 시각', value: zonedNow(now, trip.timezone).time },
  ];
  return (
    <Card className={styles.summary} flush labelledBy="plan-trip-name">
      <PhotoCover
        className={styles.summaryCover}
        src={trip.cover}
        seed={trip.name}
        title={trip.name}
        headingId="plan-trip-name"
        size="sm"
        sub={places.join(' / ')}
        badge={
          <span className={styles.summaryBadges}>
            <StatusPill tone={status === 'past' ? 'pink' : status === 'archived' ? 'chip' : 'lime'}>{TRIP_STATUS_LABEL[status]}</StatusPill>
            {trip.isSample ? <StatusPill tone="photo">샘플 여행</StatusPill> : null}
            <RealtimeChip tripId={trip.id} />
          </span>
        }
        stats={stats}
      />
      <div className={styles.summaryBody}>
        <ul className={styles.summaryFacts} aria-label="여행 정보">
          <li>
            {/* 누르면 여행 수정 화면의 날짜 달력으로 바로 가요(날짜를 잘못 골랐을 때 고치기 쉽게) */}
            <Chip
              icon={CalendarDays}
              to={`/trips/${trip.id}/edit?focus=dates`}
              title="날짜 바꾸기"
              ariaLabel={`여행 기간 ${formatRange(trip.startDate, trip.endDate)} · ${formatNights(trip.startDate, trip.endDate)}, 날짜 바꾸기`}
            >
              {formatRange(trip.startDate, trip.endDate)} · {formatNights(trip.startDate, trip.endDate)}
              <Icon icon={Pencil} size={12} />
            </Chip>
          </li>
          <li>
            {/* 하루를 09–21처럼 고정해 보여 주지 않아요(항공편이 하루의 시작·끝을 정해요). 대신 여행자 시간과의 시차, 그리고
                기기 시계(useNow, 1분마다·화면으로 돌아올 때 새로 읽어요)로 지금 현지 시각과 내 시각을 적어요. */}
            <Chip icon={Clock3} title={`여행지 시간 ${trip.timezone} · 내 기기 시간 ${home}`}>
              {/* "현지 시간 오후 7:25 · Asia/Manila · 한국보다 1시간 느려요 (내 시간 오후 8:25)" */}
              현지 시간 {localTime} · {trip.timezone} · {timeDifferenceText(home, trip.timezone, new Date(`${trip.startDate}T12:00:00Z`))}
              {home !== trip.timezone ? ` (내 시간 ${formatTimeKo(zonedNow(now, home).time)})` : ''}
            </Chip>
          </li>
        </ul>
        <TripOwnerLine tripId={trip.id} />
        <LastChangeLine trip={trip} />
        <TripConflictNote tripId={trip.id} />
        {trip.origin ? (
          <p className={styles.fineNote}>
            <OriginLink origin={trip.origin} linkClassName={styles.originLink} />
          </p>
        ) : null}
        <div className={styles.summaryEdit}>
          <CollabButton trip={trip} />
          <LinkButton to={`/trips/${trip.id}/edit`} size="sm" icon={Pencil} ariaLabel={`${trip.name} 여행 설정 바꾸기`}>
            여행 설정
          </LinkButton>
          <DeleteTripButton trip={trip} />
          <SaveTripButton trip={trip} variant={quietSave ? 'ghost' : 'primary'} />
        </div>
      </div>
    </Card>
  );
}

/** 여행 요약: 옛 디자인/새 디자인을 고른 값대로 (조각 id plan.summary) */
export const TripSummary = skinned('plan.summary', { classic: TripSummaryClassic, tripi: TripSummaryTripi });
