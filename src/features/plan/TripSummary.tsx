import { CalendarDays, Clock3, Pencil } from 'lucide-react';
import { deviceTimeZone, formatDday, formatDuration, formatNights, formatRange, formatTimeKo, timeDifferenceText, zonedNow } from '@/domain/date';
import { zoneLabel } from '@/domain/zoneLabel';
import { isFramePlace } from '@/domain/dayPlan';
import { displayTravel } from '@/domain/schedule';
import { tripStatus, tripToday } from '@/domain/trip';
import { TRIP_STATUS_LABEL, type Trip } from '@/domain/types';
import { Card, Chip, Cover, Icon, LinkButton, type StatItem, StatStrip, StatusPill } from '@/ui';
import styles from './plan.module.css';
import { OriginLink } from '@/features/shared/OriginLink';
import { sampleCreditText, useTripCover } from '@/features/shared/cityCover';
import { CollabButton } from '@/features/collab/CollabButton';
import { LastChangeLine, RealtimeChip, TripOwnerLine } from '@/features/collab/chips';
import { TripConflictNote } from '@/features/collab/TripConflictNote';
import { DeleteTripButton } from './DeleteTripButton';
import { SaveTripButton } from './SaveTripButton';
import { TripSummaryClassic } from './TripSummaryClassic';
import { skinned } from '@/parts';

/** 예산을 짧게: 864,000원 → 86.4만 원 */
function budgetShort(value: number): { value: string; unit: string } {
  if (value >= 10000) return { value: (Math.round(value / 1000) / 10).toLocaleString('ko-KR'), unit: '만원' };
  return { value: value.toLocaleString('ko-KR'), unit: '원' };
}

/**
 * 새 디자인(시안 ② 여행 상세): 한 줄 머리말(작은 사진 · 손글씨 이름 · 기간·도시·D-day · 버튼) + 숫자 요약
 * (일정 · 이동 합계 · 예산 · 현지 시각). 버튼보다 일정이 먼저 보이게 머리를 낮췄어요.
 * 삭제·같이 편집은 확인 창이 이어져서 메뉴 안에 숨기지 않고 머리 오른쪽에 작은 버튼으로 둬요.
 */
function TripSummaryTripi({ trip, now, quietSave }: { trip: Trip; now: Date; /** 떠 있는 분홍 버튼이 있으면 "변경 저장"은 흰 버튼 */ quietSave?: boolean }) {
  const status = tripStatus(trip, now);
  const home = deviceTimeZone();
  const places = trip.destinations.map((destination) => (destination.country && destination.country !== destination.city ? `${destination.city}, ${destination.country}` : destination.city));
  const localTime = formatTimeKo(zonedNow(now, trip.timezone).time);
  const dday = status === 'upcoming' ? formatDday(tripToday(trip, now), trip.startDate) : null;
  const fixedCount = trip.schedule.filter((item) => item.fixed).length;
  // 이동 합계: 추정할 수 없는 이동(좌표 없음)은 더하지 않아요(지어내지 않기, PRD AC-ID3-1)
  const travelTotal = trip.schedule.reduce((sum, item) => sum + (displayTravel(trip, item)?.minutes ?? 0), 0);
  const placeCount = trip.places.filter((place) => !isFramePlace(place)).length;
  // 표지를 고르지 않았으면 담은 장소 사진(숙소 먼저), 그것도 없으면 여행지 사진(플래그 trip.cityCover)
  const cover = useTripCover(trip, trip.cover ?? trip.lodging?.image ?? trip.places.find((place) => place.image && !isFramePlace(place))?.image);
  const stats: StatItem[] = [
    { label: fixedCount > 0 ? `일정 · 고정 ${fixedCount}` : '일정', value: trip.schedule.length, unit: '개' },
    { label: '이동 합계', value: travelTotal > 0 ? formatDuration(travelTotal) : '–' },
    trip.budget ? { label: '예산', value: budgetShort(trip.budget).value, unit: budgetShort(trip.budget).unit } : { label: '담은 장소', value: placeCount, unit: '곳' },
    { label: '현지 시각', value: zonedNow(now, trip.timezone).time },
  ];
  return (
    <Card className={styles.head} labelledBy="plan-trip-name">
      <div className={styles.headRow}>
        <span className={styles.headThumbBox} title={cover.sample ? sampleCreditText(cover.sample) : undefined}>
          <Cover src={cover.src} seed={trip.name} variant="thumb" className={styles.headThumb} />
        </span>
        <div className={styles.headText}>
          <h2 className={`display ${styles.headName}`} id="plan-trip-name">
            {trip.name}
          </h2>
          <p className={styles.headMeta}>
            <span>{places.join(' / ')}</span>
            <StatusPill tone={status === 'past' ? 'pink' : status === 'archived' ? 'chip' : 'lime'}>{dday ?? TRIP_STATUS_LABEL[status]}</StatusPill>
            {trip.isSample ? <StatusPill>샘플 여행</StatusPill> : null}
            <RealtimeChip tripId={trip.id} />
          </p>
        </div>
        <div className={styles.headActions}>
          <CollabButton trip={trip} />
          <LinkButton to={`/trips/${trip.id}/edit`} size="sm" icon={Pencil} ariaLabel={`${trip.name} 여행 설정 바꾸기`}>
            여행 설정
          </LinkButton>
          <DeleteTripButton trip={trip} />
          <SaveTripButton trip={trip} variant={quietSave ? 'ghost' : 'primary'} />
        </div>
      </div>
      <StatStrip label="여행 숫자 요약" items={stats} variant="plain" className={styles.headStats} />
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
          {/* 하루를 09–21처럼 고정해 보여 주지 않아요(항공편이 하루의 시작·끝을 정해요). 대신 시차와 지금 현지·내 시각 */}
          <Chip icon={Clock3} title={`${zoneLabel(trip.timezone, trip.destinations, trip.startDate)} · 내 기기 시간 ${home}`}>
            현지 시간 {localTime} · {zoneLabel(trip.timezone, trip.destinations, trip.startDate)} · {timeDifferenceText(home, trip.timezone, new Date(`${trip.startDate}T12:00:00Z`))}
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
    </Card>
  );
}

/** 여행 요약: 옛 디자인/새 디자인을 고른 값대로 (조각 id plan.summary) */
export const TripSummary = skinned('plan.summary', { classic: TripSummaryClassic, tripi: TripSummaryTripi });
