import { useEffect } from 'react';
import { ChevronLeft, ChevronRight, Image as ImageIcon, ImageOff, Link2Off, Trash2 } from 'lucide-react';
import { type LocalDate, formatMonthDayWeek, formatDayNumber } from '@/domain/date';
import { photoLocalMoment } from '@/domain/photoMatch';
import { tripDayNumber } from '@/domain/trip';
import type { PhotoMeta, Trip } from '@/domain/types';
import { Button, Chip, Cover, Dialog, Icon, IconButton, SelectField } from '@/ui';
import { linkOptions, targetFromValue, tripDates, valueFromLink } from './model';
import { PhotoNoteField } from './PhotoNoteField';
import { useDiaryActions } from './useDiaryActions';
import styles from './diary.module.css';

interface Props {
  trip: Trip;
  photos: readonly PhotoMeta[];
  index: number;
  onIndex: (index: number) => void;
  onClose: () => void;
}

/** 사진 크게 보기. ←/→ 키로 넘기고 Esc로 닫아요. 연결 바꾸기·대표 사진·삭제(되돌리기). */
export function PhotoLightbox({ trip, photos, index, onIndex, onClose }: Props) {
  const actions = useDiaryActions(trip);
  const photo = photos[index];
  const count = photos.length;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'SELECT' || target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (event.key === 'ArrowRight' && index < count - 1) {
        event.preventDefault();
        onIndex(index + 1);
      } else if (event.key === 'ArrowLeft' && index > 0) {
        event.preventDefault();
        onIndex(index - 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [index, count, onIndex]);

  // 지워서 사진이 없어지면 닫아요
  useEffect(() => {
    if (!photo) onClose();
  }, [photo, onClose]);

  if (!photo) return null;

  const moment = photoLocalMoment(photo, trip.timezone);
  const date = photo.date as LocalDate | undefined;
  const isCover = trip.cover === `photo:${photo.id}`;
  const linked = !!(photo.placeId || photo.visitId);

  return (
    <Dialog open onClose={onClose} title="사진 크게 보기" wide>
      <div className={styles.lightbox}>
        <div className={styles.lightStage}>
          {photo.fileMissing ? (
            // 사진 정보만 있고 파일이 없는 사진: 자동 그림 대신 앨범과 같은 "파일 없음" 표시 (PRD §7 다이어리 에러 상태)
            <div className={styles.lightMissing} role="img" aria-label={`${photo.fileName} 사진 파일 없음`}>
              <Icon icon={ImageOff} size={28} />
              <p className={styles.lightMissingTitle}>이 사진의 원본을 이 기기에서 찾지 못했어요</p>
              <p className={styles.lightMissingBody}>사진 정보와 연결은 그대로예요. 사진까지 담은 백업(ZIP)을 가져오면 다시 보여요.</p>
            </div>
          ) : (
            <Cover src={`photo:${photo.id}`} seed={photo.id} variant="full" alt={`${photo.fileName} 사진`} className={styles.lightImg} eager />
          )}
          <IconButton icon={ChevronLeft} label="이전 사진" variant="photo" className={styles.lightPrev} disabled={index === 0} onClick={() => onIndex(index - 1)} />
          <IconButton icon={ChevronRight} label="다음 사진" variant="photo" className={styles.lightNext} disabled={index >= count - 1} onClick={() => onIndex(index + 1)} />
        </div>
        <div className={styles.lightMeta}>
          <p className={styles.lightCount} aria-live="polite">
            {index + 1} / {count}
          </p>
          <p className={styles.lightWhen}>
            {date ? `${formatDayNumber(tripDayNumber(trip, date) ?? 0)} · ${formatMonthDayWeek(date)}` : '날짜 없음'}
            {moment ? ` · ${moment.time}` : ''}
          </p>
          <div className={styles.chipRow}>
            {moment?.assumedLocal ? <Chip variant="warn">시간대 정보가 없어 현지 시각으로 봤어요</Chip> : null}
            {!moment ? <Chip variant="warn">촬영 시각 없음</Chip> : null}
            {isCover ? <Chip variant="pink">대표 사진</Chip> : null}
            {photo.linkSource === 'gps' ? <Chip>위치로 연결</Chip> : photo.linkSource === 'time' ? <Chip>촬영 시각으로 연결</Chip> : photo.linkSource === 'user' ? <Chip>직접 연결</Chip> : null}
          </div>
          {(photo.linkSource === 'gps' || photo.linkSource === 'time') && photo.evidence && photo.evidence.length > 0 ? <p className={styles.lightEvidence}>{photo.evidence.join(' ')}</p> : null}
          <div className={styles.formRow}>
            <SelectField
              label="날짜"
              value={date ?? ''}
              options={tripDates(trip).map((value) => ({ value, label: `${formatDayNumber(tripDayNumber(trip, value) ?? 0)} · ${formatMonthDayWeek(value)}` }))}
              onChange={(value) => actions.relinkPhoto(photo, { date: value })}
            />
            <SelectField
              label="연결한 곳"
              value={valueFromLink(photo)}
              options={linkOptions(trip, date)}
              onChange={(value) => {
                if (!date) return;
                const target = targetFromValue(trip, date, value);
                if (!target) actions.relinkPhoto(photo, null);
                else actions.relinkPhoto(photo, { date, placeId: target.placeId, visitId: target.visitId });
              }}
            />
          </div>
          <PhotoNoteField key={photo.id} photo={photo} />
          <div className={styles.lightActions}>
            <Button size="sm" icon={ImageIcon} disabled={isCover} onClick={() => actions.setCover(photo.id)}>
              {isCover ? '대표 사진이에요' : '대표 사진으로'}
            </Button>
            <Button size="sm" icon={Link2Off} disabled={!linked} onClick={() => actions.relinkPhoto(photo, null)}>
              연결 풀기
            </Button>
            <Button size="sm" variant="danger" icon={Trash2} onClick={() => actions.deletePhotos([photo.id])}>
              앱에서 지우기
            </Button>
            <Button size="sm" variant="quiet" onClick={onClose}>
              닫기
            </Button>
          </div>
        </div>
      </div>
    </Dialog>
  );
}
