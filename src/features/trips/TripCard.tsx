import { memo, useEffect, useState } from 'react';
import { Archive, ArchiveRestore, BookOpen, MapPinned, Pencil, Share2, Trash2 } from 'lucide-react';
import { useTripAccess } from '@/data/hooks';
import { formatNights, formatRange } from '@/domain/date';
import { tripTitlePlace } from '@/domain/trip';
import { TRIP_STATUS_LABEL, type Trip, type TripStatus } from '@/domain/types';
import { Card, Chip, Cover, IconButton, IconLink, LinkButton, cx } from '@/ui';
import { canShare, editHref, shareHref } from './actions';
import styles from './trips.module.css';
import { OriginLink } from '@/features/shared/OriginLink';
import { SharedTripChip, TripOwnerLine } from '@/features/collab/chips';
import { LeaveTripButton } from '@/features/collab/LeaveTripDialog';
import { SharedDeleteDialog } from '@/features/collab/SharedDeleteDialog';

interface Props {
  trip: Trip;
  status: TripStatus;
  onArchive: (trip: Trip) => void;
  onRemove: (trip: Trip) => void;
  /** 사용자가 고른 표지가 없을 때 쓸 첫 사진 (`photo:<id>`) */
  photoCover?: string;
  /** "계획 N곳 · 다녀옴 M곳" (PRD AC-ID1-3). 계획도 기록도 없으면 없음 */
  progress?: string | null;
  /** 예정 여행의 D-day ("D-12") */
  dday?: string | null;
  /** 다이어리 등에서 `?trip=`으로 찾아온 여행: 떠나기 전 준비를 펼쳐 보여요 */
  focused?: boolean;
}

/** 상태 칩: 예정·여행 중은 연두(앞으로·나), 지난 여행은 분홍(다녀온 곳). 글자로도 구분해요. (지난 여행은 다이어리 책장에서 보여요) */
function StatusChip({ status }: { status: TripStatus }) {
  const variant = status === 'past' ? 'pink' : status === 'archived' ? 'light' : 'lime';
  return <Chip variant={variant}>{TRIP_STATUS_LABEL[status]}</Chip>;
}

export const TripCard = memo(function TripCard({ trip, status, onArchive, onRemove, photoCover, progress, dday, focused }: Props) {
  const place = tripTitlePlace(trip) || '목적지 미정';
  const archived = status === 'archived';
  const past = status === 'past';
  const cover = trip.cover ?? photoCover ?? trip.places.find((item) => item.image)?.image;
  const titleId = `trip-${trip.id}`;
  const planTo = `/plan?trip=${trip.id}`;
  const diaryTo = `/diary?trip=${trip.id}`;
  const upcoming = status === 'upcoming';
  // 같이 쓰는 여행: 칩을 붙이고, 편집자에게는 공유 일정·삭제 대신 나가기 (docs/design/collab.md 2-3, 2-6)
  const access = useTripAccess(trip.id);
  const editor = access.role === 'editor';
  // 소유자가 같이 쓰는 여행을 지우면 멤버에게 미치는 일을 먼저 알려요 (혼자 쓰는 여행은 바로 지우고 되돌리기)
  const [confirmRemove, setConfirmRemove] = useState(false);
  const askRemove = () => (access.shared ? setConfirmRemove(true) : onRemove(trip));

  // 다이어리 등에서 ?trip= 으로 찾아온 여행: 그 카드로 스크롤해요
  useEffect(() => {
    if (!focused) return;
    document.getElementById(titleId)?.closest('article')?.scrollIntoView({ block: 'center' });
  }, [focused, titleId]);

  return (
    <Card as="article" flush labelledBy={titleId} className={cx(styles.card, archived && styles.cardArchived, focused && styles.cardFocused)}>
      <div className={styles.photo}>
        <Cover src={cover} seed={trip.name} variant="thumb" />
        <div className={styles.scrim} aria-hidden="true" />
        <div className={styles.photoTop}>
          <StatusChip status={status} />
          <SharedTripChip shared={access.shared} variant="photo" />
          {trip.isSample ? <Chip variant="photo">샘플 여행</Chip> : null}
        </div>
        <p className={cx('display', styles.place)}>{place}</p>
      </div>
      <div className={styles.body}>
        <h3 className={cx('display', styles.name)} id={titleId}>
          {trip.name}
        </h3>
        <p className={styles.meta}>
          {formatRange(trip.startDate, trip.endDate)}
          <span aria-hidden="true"> · </span>
          <span>{formatNights(trip.startDate, trip.endDate)}</span>
          {upcoming && dday ? <span className={styles.ddayChip}>{dday}</span> : null}
          {access.role !== 'owner' ? <TripOwnerLine tripId={trip.id} inline /> : null}
        </p>
        {progress ? (
          <p className={styles.progress}>
            <span className={styles.progressDot} aria-hidden="true" />
            {progress}
          </p>
        ) : null}
        {trip.origin ? (
          <p className={styles.origin}>
            <OriginLink origin={trip.origin} linkClassName={styles.originLink} />
          </p>
        ) : null}
        <div className={styles.actions}>
          {archived ? (
            <Chip icon={ArchiveRestore} onClick={() => onArchive(trip)} ariaLabel={`${trip.name} 보관 해제`}>
              보관 해제
            </Chip>
          ) : (
            <div className={styles.mainActions}>
              {upcoming ? (
                // 여행 수정 2단계: 시간 설정 → 여행 계획 (항공편·준비물은 다이어리에서)
                <LinkButton to={editHref(trip)} size="sm" variant="primary" icon={Pencil} ariaLabel={`${trip.name} 여행 수정`}>
                  여행 수정
                </LinkButton>
              ) : (
                <LinkButton to={diaryTo} size="sm" variant={past ? 'primary' : 'ghost'} icon={BookOpen} ariaLabel={`${trip.name} 다이어리`}>
                  다이어리
                </LinkButton>
              )}
              <LinkButton to={planTo} size="sm" variant={past || upcoming ? 'ghost' : 'primary'} icon={MapPinned} ariaLabel={`${trip.name} 일정 계획`}>
                일정 계획
              </LinkButton>
            </div>
          )}
          <div className={styles.iconActions}>
            {canShare(trip) && !editor ? <IconLink to={shareHref(trip)} icon={Share2} label={`${trip.name} 공유 일정으로 올리기`} size="sm" /> : null}
            {!upcoming || archived ? <IconLink to={editHref(trip)} icon={Pencil} label={`${trip.name} 수정`} size="sm" /> : null}
            {!archived ? <IconButton icon={Archive} label={`${trip.name} 보관`} size="sm" onClick={() => onArchive(trip)} /> : null}
            {editor ? <LeaveTripButton trip={trip} iconOnly /> : <IconButton icon={Trash2} label={`${trip.name} 삭제`} size="sm" onClick={askRemove} />}
          </div>
        </div>
      </div>
      {!editor && access.shared ? (
        <SharedDeleteDialog
          trip={trip}
          open={confirmRemove}
          onClose={() => setConfirmRemove(false)}
          onConfirm={() => {
            setConfirmRemove(false);
            onRemove(trip);
          }}
        />
      ) : null}
    </Card>
  );
});
