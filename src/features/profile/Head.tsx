import { type ReactNode, useMemo } from 'react';
import { useNow, usePhotos, usePreferences, useTrips } from '@/data/hooks';
import { headline } from '@/domain/stats';
import { tripCoverRef, tripStatus } from '@/domain/trip';
import { Nothing, skinned } from '@/parts';
import { Cover, StatStrip } from '@/ui';
import styles from './profile.module.css';

// 동그란 사진의 기본값은 홈 계정 카드와 같아요(src/features/home/AccountCard.tsx)
const DEFAULT_AVATAR = 'asset:/img/kyoto-a.webp';
const DEFAULT_BANNER = 'asset:/img/kyoto-b.webp';

interface HeadProps {
  /** 이름 오른쪽 작은 버튼 자리 ("이름·사진 바꾸기") */
  action?: ReactNode;
  /** 이름 줄 바로 아래 (펼친 편집 칸) */
  children?: ReactNode;
}

/**
 * (새 디자인) 프로필 맨 위: 여행 사진 배너 + 배너 아래쪽에 걸친 동그란 내 사진, 손글씨 이름, 숫자 세 칸.
 * 배너는 가장 최근 다녀온 여행(없으면 다음 여행)의 표지예요(표지가 없으면 그 여행 그림). 여행이 없으면 기본 사진이에요.
 */
function ProfileHeadTripi({ action, children }: HeadProps) {
  const preferences = usePreferences();
  const trips = useTrips();
  const photos = usePhotos();
  const now = useNow();
  const numbers = useMemo(() => headline(trips, photos, now), [trips, photos, now]);
  const avatar = preferences.avatar ?? DEFAULT_AVATAR;
  const banner = useMemo(() => {
    const live = trips.filter((trip) => !trip.archived);
    const past = live.filter((trip) => tripStatus(trip, now) === 'past').sort((a, b) => b.endDate.localeCompare(a.endDate))[0];
    const next = live.filter((trip) => tripStatus(trip, now) !== 'past').sort((a, b) => a.startDate.localeCompare(b.startDate))[0];
    const trip = past ?? next;
    const src = trip ? tripCoverRef(trip, photos) : DEFAULT_BANNER;
    // 배너와 동그란 사진이 같은 사진이면 겹쳐 보여서 기본 배너로 바꿔요
    return { src: src === avatar ? (avatar === DEFAULT_BANNER ? DEFAULT_AVATAR : DEFAULT_BANNER) : src, seed: trip?.name ?? 'profile' };
  }, [trips, photos, now, avatar]);
  const name = preferences.name?.trim() || '여행자';
  return (
    <div className={styles.tripiHead}>
      <div className={styles.banner}>
        <Cover src={banner.src} seed={banner.seed} className={styles.bannerMedia} sizes="(max-width: 767px) 100vw, 560px" />
        <span className={styles.avatarRing} aria-hidden="true">
          <Cover src={avatar} seed={name} variant="thumb" className={styles.avatarCircle} />
        </span>
      </div>
      <div className={styles.nameRow}>
        <h2 className={styles.name}>{name}</h2>
        {action}
      </div>
      {children}
      <StatStrip
        className={styles.headStats}
        variant="plain"
        label="나의 여행 기록"
        items={[
          { label: '다녀온 여행', value: numbers.tripsDone },
          { label: '다녀온 나라', value: numbers.countriesVisited },
          { label: '여행한 날', value: numbers.travelDays },
        ]}
      />
    </div>
  );
}

/** 프로필 위쪽: 옛 디자인은 없음 (조각 id profile.head) */
export const ProfileHead = skinned<HeadProps>('profile.head', { classic: Nothing, tripi: ProfileHeadTripi });
