import { CalendarRange, Settings } from 'lucide-react';
import { type LocalDate, countDays, formatRangeWithYear } from '@/domain/date';
import { tripCoverRef } from '@/domain/trip';
import type { PhotoMeta, Trip, TripStatus } from '@/domain/types';
import { Chip, Cover, IconLink, LinkButton } from '@/ui';
import styles from './diary.module.css';
import { CollabButton } from '@/features/collab/CollabButton';
import { LastChangeLine, RealtimeChip, SharedTripChipFor } from '@/features/collab/chips';

/**
 * 배너 사진의 그려질 너비. 배너는 낮고 넓어서(object-fit: cover) 너비가 기준이에요.
 * 모바일은 화면 폭에서 셸 여백(28px)을 뺀 만큼(412px 화면 384px) → 고밀도 화면에서 720w 변형을 골라요(원본 900px 78KB 대신 약 48KB).
 * 첫 실행 다이어리의 LCP예요.
 * src/app/lcpHint.ts의 FIRST_RUN_HINTS['/diary']와 같아야 해요.
 */
export const BANNER_SIZES = '(max-width: 767px) calc(100vw - 28px), 900px';

const STATUS_TEXT: Record<TripStatus, string> = { upcoming: '떠나기 전', ongoing: '여행 중', past: '다녀온 여행', archived: '보관한 여행' };

/** 어느 여행의 다이어리인지: 대표 사진 위에 여행 이름·기간·도시 */
export function TripBanner({ trip, status, photoCount, visitCount, photos, today, daysLeft }: { trip: Trip; status: TripStatus; photoCount: number; visitCount: number; photos: readonly PhotoMeta[]; today: LocalDate; daysLeft?: number }) {
  const cover = tripCoverRef(trip, photos);
  const ownPhoto = cover?.startsWith('photo:');
  const cities = trip.destinations.map((destination) => destination.city).join(' · ');
  return (
    <section className={styles.banner} aria-labelledby="diary-trip-name">
      <Cover src={cover} seed={trip.name} className={styles.bannerCover} priority sizes={BANNER_SIZES} />
      <div className={styles.bannerScrim} aria-hidden="true" />
      <div className={styles.bannerBody}>
        <div className={styles.chipRow}>
          <Chip variant="photo">{STATUS_TEXT[status]}</Chip>
          {trip.isSample ? <Chip variant="photo">샘플 여행</Chip> : null}
          <SharedTripChipFor tripId={trip.id} variant="photo" />
          <RealtimeChip tripId={trip.id} variant="photo" />
          {cover ? <Chip variant="photo">{ownPhoto ? '내 여행 사진' : '여행 분위기 참고 사진'}</Chip> : null}
        </div>
        <h2 className={`display ${styles.bannerName}`} id="diary-trip-name">
          {trip.name}
        </h2>
        <p className={styles.bannerMeta}>
          {cities} · {formatRangeWithYear(trip.startDate, trip.endDate, today)} · {countDays(trip.startDate, trip.endDate)}일
        </p>
        <LastChangeLine trip={trip} onPhoto />
        <p className={styles.bannerStats}>
          {daysLeft !== undefined && daysLeft > 0 ? (
            // 떠나기 전: 방문·사진 수 대신 출발까지 남은 날을 크게
            <span className={styles.bannerDday}>
              <strong>D-{daysLeft}</strong> {daysLeft === 1 ? '내일 출발해요!' : `출발까지 ${daysLeft}일 남았어요`}
            </span>
          ) : (
            <>
              <span>
                <strong>{visitCount}</strong> 방문 기록
              </span>
              <span>
                <strong>{photoCount}</strong> 사진
              </span>
            </>
          )}
        </p>
      </div>
      <div className={styles.bannerActions}>
        <LinkButton to={`/plan?trip=${trip.id}`} size="sm" icon={CalendarRange} className={styles.bannerLink}>
          일정 보기
        </LinkButton>
        <CollabButton trip={trip} variant="photo" />
        <IconLink to={`/trips/${trip.id}/edit`} icon={Settings} label={`${trip.name} 설정`} variant="photo" size="sm" />
      </div>
    </section>
  );
}
