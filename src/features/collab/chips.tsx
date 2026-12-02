/**
 * 같이 쓰는 여행 표시 조각: 함께 편집 칩(2-3), 실시간 끊김 칩(2-5), 최근 변경 줄(2-4), 사진 안내(10장).
 */
import { useEffect, useState } from 'react';
import { CloudOff, Users } from 'lucide-react';
import { type RealtimeStatus, recentChange, useNow, useTripAccess, useTripMembers, useTripOwnerName, useTripPresence } from '@/data/hooks';
import type { Trip } from '@/domain/types';
import { Chip, Note, cx } from '@/ui';
import { COLLAB_COPY } from './model';
import styles from './collab.module.css';

/** 같이 쓰는 여행이면 "함께 편집" 칩 (2-3). 목록·홈·캘린더·배너 */
export function SharedTripChip({ shared, variant = 'light' }: { shared: boolean; variant?: 'light' | 'photo' }) {
  if (!shared) return null;
  return (
    <Chip variant={variant} icon={Users}>
      함께 편집
    </Chip>
  );
}

/** 여행 id로 판단하는 "함께 편집" 칩 (카드·패널에 한 줄로 넣을 때) */
export function SharedTripChipFor({ tripId, variant = 'light' }: { tripId: string; variant?: 'light' | 'photo' }) {
  return <SharedTripChip shared={useTripAccess(tripId).shared} variant={variant} />;
}

/**
 * "○○님의 여행" (2-3): 편집자로 참여한 여행에만, 소유자 닉네임을 받은 뒤에만. 내 여행·닉네임 없음이면 그리지 않아요.
 * inline이면 카드 메타 줄 끝에 " · ○○님의 여행"으로, 아니면 12px 보조 줄로 그려요.
 */
export function TripOwnerLine({ tripId, inline = false, className }: { tripId: string; inline?: boolean; className?: string }) {
  const name = useTripOwnerName(tripId);
  if (!name) return null;
  if (inline) {
    return (
      <span className={cx(styles.ownerName, className)}>
        <span aria-hidden="true"> · </span>
        <span>{name}님의 여행</span>
      </span>
    );
  }
  return (
    <p className={cx(styles.lastChange, className)}>
      <span>{name}님의 여행</span>
    </p>
  );
}

/** 끊김이 이만큼 이어질 때만 칩을 보여요(잠깐 끊김에 깜빡이지 않게) */
export const OFFLINE_CHIP_DELAY_MS = 5_000;

/** 실시간 상태가 offline으로 5초 넘게 이어졌는지 */
export function useLongOffline(status: RealtimeStatus): boolean {
  const offline = status === 'offline';
  const [long, setLong] = useState(false);
  if (!offline && long) setLong(false);
  useEffect(() => {
    if (!offline) return undefined;
    const timer = setTimeout(() => setLong(true), OFFLINE_CHIP_DELAY_MS);
    return () => clearTimeout(timer);
  }, [offline]);
  return offline && long;
}

/** 실시간 끊김 칩 (2-5). 같이 쓰는 여행에서만 상태가 offline이 돼요 */
export function RealtimeChip({ tripId, variant = 'warn' }: { tripId: string; variant?: 'warn' | 'photo' }) {
  const { status } = useTripPresence(tripId);
  const show = useLongOffline(status);
  if (!show) return null;
  return (
    <Chip variant={variant} icon={CloudOff} title={COLLAB_COPY.realtimeOff} ariaLabel={`실시간 끊김. ${COLLAB_COPY.realtimeOff}`}>
      실시간 끊김
    </Chip>
  );
}

/** 실시간 끊김 안내 (시트 맨 위) */
export function RealtimeOffNote({ status }: { status: RealtimeStatus }) {
  const show = useLongOffline(status);
  return show ? <Note tone="warn">{COLLAB_COPY.realtimeOff}</Note> : null;
}

/** "최근 변경: 민지 · 3분 전" (2-4). 같이 쓰는 여행이고 고친 사람이 있는 항목이 있을 때만 */
export function LastChangeLine({ trip, onPhoto = false, className }: { trip: Trip; onPhoto?: boolean; className?: string }) {
  const access = useTripAccess(trip.id);
  const me = useTripAccess(null).ownerId;
  const { members } = useTripMembers(access.shared ? trip.id : null);
  const now = useNow();
  if (!access.shared) return null;
  const change = recentChange(trip, members, now, { me });
  if (!change) return null;
  const member = members.find((item) => item.userId.toLowerCase() === change.userId);
  return (
    <p className={cx(styles.lastChange, onPhoto && styles.onPhoto, className)}>
      {member ? <span className={styles.dot8} style={{ background: `var(${member.color})` }} aria-hidden="true" /> : null}
      최근 변경: {change.nickname} · {change.when}
    </p>
  );
}

/** 사진 안내 (10장). full이면 시트의 전체 문구, 아니면 한 줄 */
export function PhotoShareNote({ full = false, className }: { full?: boolean; className?: string }) {
  if (full) return <Note className={className}>{COLLAB_COPY.photoNote}</Note>;
  return <p className={cx(styles.fine, className)}>{COLLAB_COPY.photoLine}</p>;
}

/** 같이 쓰는 여행이면 사진 안내 한 줄 (10장: 사진으로 흐름 채우기 첫 화면) */
export function SharedPhotoLine({ tripId }: { tripId: string }) {
  return useTripAccess(tripId).shared ? <PhotoShareNote /> : null;
}
