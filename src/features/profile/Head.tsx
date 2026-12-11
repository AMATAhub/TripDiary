import { useMemo } from 'react';
import { useNow, usePhotos, usePreferences, useTrips } from '@/data/hooks';
import { headline } from '@/domain/stats';
import { Nothing, skinned } from '@/parts';
import { PhotoCover } from '@/ui';
import styles from './profile.module.css';

/** (새 디자인) 프로필 맨 위: 내 사진 표지 위에 이름(손글씨)과 숫자 세 개 */
function ProfileHeadTripi() {
  const preferences = usePreferences();
  const trips = useTrips();
  const photos = usePhotos();
  const now = useNow();
  const numbers = useMemo(() => headline(trips, photos, now), [trips, photos, now]);
  const name = preferences.name?.trim() || '여행자';
  return (
    <PhotoCover
      className={styles.head}
      src={preferences.avatar ?? 'asset:/img/kyoto-a.webp'}
      seed={name}
      title={name}
      sub="나의 여행 기록"
      size="md"
      stats={[
        { label: '다녀온 여행', value: numbers.tripsDone, unit: '개' },
        { label: '다녀온 나라', value: numbers.countriesVisited, unit: '곳' },
        { label: '여행한 날', value: numbers.travelDays, unit: '일' },
      ]}
    />
  );
}

/** 프로필 위쪽: 옛 디자인은 없음 (조각 id profile.head) */
export const ProfileHead = skinned('profile.head', { classic: Nothing, tripi: ProfileHeadTripi });
