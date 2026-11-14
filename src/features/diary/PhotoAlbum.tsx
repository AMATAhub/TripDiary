import { useCallback, useMemo, useRef, useState } from 'react';
import { ImagePlus } from 'lucide-react';
import { type LocalDate, formatMonthDayWeek, formatDayNumber } from '@/domain/date';
import { tripDayNumber } from '@/domain/trip';
import type { PhotoMeta, Trip } from '@/domain/types';
import { Button, Chip, EmptyState } from '@/ui';
import { photoLinkLabel, photoTime } from './model';
import { PhotoThumb } from './PhotoThumb';
import { useSentinel } from './useVisible';
import styles from './diary.module.css';

const PAGE = 60;

type Scope = 'day' | 'trip';

interface Section {
  date: LocalDate;
  photos: PhotoMeta[];
}

/**
 * 사진 앨범. 수백 장이어도 부드럽게: 60장씩 이어 붙이고(끝에 닿으면 자동),
 * 썸네일은 화면 가까이 온 것만 불러와요.
 */
export function PhotoAlbum({ trip, date, photos, onOpen, onImport }: { trip: Trip; date: LocalDate; photos: readonly PhotoMeta[]; onOpen: (ids: string[], index: number) => void; onImport: () => void }) {
  const [scope, setScope] = useState<Scope>('day');
  const [limit, setLimit] = useState(PAGE);
  const [limitKey, setLimitKey] = useState(`${scope}|${date}`);
  const sentinel = useRef<HTMLDivElement>(null);

  // 범위·날짜가 바뀌면 처음 60장부터
  if (limitKey !== `${scope}|${date}`) {
    setLimitKey(`${scope}|${date}`);
    setLimit(PAGE);
  }

  const ordered = useMemo(() => {
    const list = photos
      .filter((photo) => photo.date && (scope === 'trip' || photo.date === date))
      .map((photo) => ({ photo, time: photoTime(photo, trip.timezone) ?? '99:99' }));
    list.sort((a, b) => (a.photo.date ?? '').localeCompare(b.photo.date ?? '') || a.time.localeCompare(b.time) || a.photo.createdAt.localeCompare(b.photo.createdAt));
    return list.map((entry) => entry.photo);
  }, [photos, scope, date, trip.timezone]);

  const ids = useMemo(() => ordered.map((photo) => photo.id), [ordered]);
  const shown = ordered.slice(0, limit);
  const sections = useMemo(() => {
    const out: Section[] = [];
    for (const photo of shown) {
      const last = out[out.length - 1];
      if (last && last.date === photo.date) last.photos.push(photo);
      else out.push({ date: photo.date as LocalDate, photos: [photo] });
    }
    return out;
  }, [shown]);

  const more = useCallback(() => setLimit((current) => current + PAGE), []);
  useSentinel(sentinel, more, ordered.length > limit);

  const tripTotal = useMemo(() => photos.filter((photo) => photo.date).length, [photos]);
  let index = 0;

  return (
    <div className={styles.album}>
      <div className={styles.albumBar}>
        <div className={styles.chipRow} role="group" aria-label="앨범 범위">
          <Chip selected={scope === 'day'} onClick={() => setScope('day')}>
            이 날 {photos.filter((photo) => photo.date === date).length}
          </Chip>
          <Chip selected={scope === 'trip'} onClick={() => setScope('trip')}>
            여행 전체 {tripTotal}
          </Chip>
        </div>
        <Button size="sm" icon={ImagePlus} onClick={onImport}>
          사진 가져오기
        </Button>
      </div>

      {ordered.length === 0 ? (
        <EmptyState
          icon={ImagePlus}
          title={scope === 'day' ? '아직 이 날의 사진이 없어요' : '아직 가져온 사진이 없어요'}
          body="사진을 가져오거나, 사진 없이 한 줄 감상만 남겨도 좋아요."
          actions={
            <Button size="sm" variant="primary" onClick={onImport}>
              사진 가져오기
            </Button>
          }
        />
      ) : (
        sections.map((section) => (
          <section key={section.date} className={styles.albumSection} aria-label={`${formatMonthDayWeek(section.date)} 사진`}>
            {scope === 'trip' ? (
              <h3 className={styles.albumDay}>
                {formatDayNumber(tripDayNumber(trip, section.date) ?? 0)} · {formatMonthDayWeek(section.date)}
              </h3>
            ) : null}
            <div className={styles.albumGrid}>
              {section.photos.map((photo) => {
                const position = index++;
                const time = photoTime(photo, trip.timezone);
                return (
                  <PhotoThumb
                    key={photo.id}
                    photo={photo}
                    label={`${formatMonthDayWeek(photo.date as LocalDate)}${time ? ` ${time}` : ''} 사진 · ${photoLinkLabel(trip, photo)} · 크게 보기`}
                    onOpen={() => onOpen(ids, position)}
                  />
                );
              })}
            </div>
          </section>
        ))
      )}
      {ordered.length > limit ? (
        <div ref={sentinel} className={styles.albumMore}>
          <Button size="sm" variant="quiet" onClick={more}>
            사진 더 보기 ({ordered.length - limit}장 남음)
          </Button>
        </div>
      ) : null}
    </div>
  );
}
