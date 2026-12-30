import { CalendarDays, Clock3, Globe2, Pencil } from 'lucide-react';
import { deviceTimeZone, formatNights, formatRange, formatTimeKo, timeDifferenceText, zonedNow } from '@/domain/date';
import { zoneLabel } from '@/domain/zoneLabel';
import { tripStatus } from '@/domain/trip';
import { TRIP_STATUS_LABEL, type Trip } from '@/domain/types';
import { Card, Chip, Cover, Icon, LinkButton } from '@/ui';
import planStyles from './plan.module.css';
import styles from './summaryClassic.module.css';
import { OriginLink } from '@/features/shared/OriginLink';
import { CollabButton } from '@/features/collab/CollabButton';
import { LastChangeLine, RealtimeChip, TripOwnerLine } from '@/features/collab/chips';
import { TripConflictNote } from '@/features/collab/TripConflictNote';
import { DeleteTripButton } from './DeleteTripButton';
import { SaveTripButton } from './SaveTripButton';

/** (옛 디자인) 어느 여행인지 한 줄로: 커버 · 여행 이름 · 기간 · 나라·도시 · 현지 시간대와 내 시간과의 시차 · 설정 링크 */
export function TripSummaryClassic({ trip, now, quietSave }: { trip: Trip; now: Date; /** 떠 있는 분홍 버튼이 있으면 "변경 저장"은 흰 버튼 */ quietSave?: boolean }) {
  const status = tripStatus(trip, now);
  const home = deviceTimeZone();
  const places = trip.destinations.map((destination) => (destination.country && destination.country !== destination.city ? `${destination.city} · ${destination.country}` : destination.city));
  return (
    <Card className={styles.summary} labelledBy="plan-trip-name">
      <div className={styles.summaryCover} aria-hidden="true">
        <Cover src={trip.cover} seed={trip.name} />
      </div>
      <div className={styles.summaryBody}>
        <div className={styles.summaryTitleRow}>
          <h2 id="plan-trip-name" className={`display ${styles.summaryName}`}>
            {trip.name}
          </h2>
          <Chip variant={status === 'past' ? 'pink' : status === 'archived' ? 'light' : 'lime'}>{TRIP_STATUS_LABEL[status]}</Chip>
          {trip.isSample ? <Chip variant="dashed">샘플 여행</Chip> : null}
          <RealtimeChip tripId={trip.id} />
        </div>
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
          {places.map((place) => (
            <li key={place}>
              <Chip icon={Globe2}>
                {place}
              </Chip>
            </li>
          ))}
          <li>
            {/* 하루를 09–21처럼 고정해 보여 주지 않아요(항공편이 하루의 시작·끝을 정해요). 대신 여행자 시간과의 시차, 그리고
                기기 시계(useNow, 1분마다·화면으로 돌아올 때 새로 읽어요)로 지금 현지 시각과 내 시각을 적어요. */}
            <Chip icon={Clock3} title={`${zoneLabel(trip.timezone, trip.destinations, trip.startDate)} · 내 기기 시간 ${home}`}>
              {/* 지금 현지 시각을 맨 앞에: "현지 시간 오후 7:25 · Asia/Manila · 한국보다 1시간 느려요 (내 시간 오후 8:25)" */}
              현지 시간 {formatTimeKo(zonedNow(now, trip.timezone).time)} · {zoneLabel(trip.timezone, trip.destinations, trip.startDate)} · {timeDifferenceText(home, trip.timezone, new Date(`${trip.startDate}T12:00:00Z`))}
              {home !== trip.timezone ? ` (내 시간 ${formatTimeKo(zonedNow(now, home).time)})` : ''}
            </Chip>
          </li>
        </ul>
        <TripOwnerLine tripId={trip.id} />
        <LastChangeLine trip={trip} />
        <TripConflictNote tripId={trip.id} />
        {trip.origin ? (
          <p className={planStyles.fineNote}>
            <OriginLink origin={trip.origin} linkClassName={planStyles.originLink} />
          </p>
        ) : null}
      </div>
      <div className={styles.summaryEdit}>
        <CollabButton trip={trip} />
        <LinkButton to={`/trips/${trip.id}/edit`} size="sm" icon={Pencil} ariaLabel={`${trip.name} 여행 설정 바꾸기`}>
          여행 설정
        </LinkButton>
        <DeleteTripButton trip={trip} />
        <SaveTripButton trip={trip} variant={quietSave ? 'ghost' : 'primary'} />
      </div>
    </Card>
  );
}
