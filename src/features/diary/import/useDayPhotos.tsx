import { type ReactNode, useEffect, useRef, useState } from 'react';
import { usePreferences, useStore } from '@/data/hooks';
import type { LocalDate } from '@/domain/date';
import { thresholdsFromPreferences } from '@/domain/photoMatch';
import { tripDayNumber } from '@/domain/trip';
import { type Trip, newId } from '@/domain/types';
import { getNow } from '@/platform/clock';
import { photoPlatform, pickFailureMessage, yieldToUi } from '@/platform/photos';
import { Button, Dialog, useToast } from '@/ui';
import { PhotoConsentDialog } from './PhotoConsentDialog';
import { type ImportItem, newItem, resolveItem, toPhotoMeta } from './importModel';
import styles from '../diary.module.css';

/** 고른 날에 담기: 찍은 때와 달라도 사용자가 고른 날이 먼저예요. 같은 날의 장소를 찾았을 때만 그 장소에 이어요 */
export function onDay(item: ImportItem, date: LocalDate): ImportItem {
  const sameDay = item.choice.include && item.choice.date === date;
  return { ...item, choice: sameDay ? item.choice : { include: true, date, target: null, linkSource: 'none' } };
}

/**
 * 하루 칸에 바로 사진 넣기: 사진을 고르면 검토 창 없이 그날에 담고, 되돌릴 수 있어요.
 * 날짜·장소를 하나씩 확인하는 가져오기는 다이어리 안의 "사진 가져오기"(ImportDialog)예요.
 */
export function useDayPhotos(trip: Trip): { add: (date: LocalDate) => void; dialogs: ReactNode } {
  const store = useStore();
  const toast = useToast();
  const { permissions, photoMatch } = usePreferences();
  const [asking, setAsking] = useState<LocalDate | null>(null);
  const [progress, setProgress] = useState<{ day: number; done: number; total: number } | null>(null);
  const busy = useRef(false);
  const stop = useRef(false);
  useEffect(
    () => () => {
      stop.current = true;
    },
    [],
  );

  const save = async (picked: File[], date: LocalDate) => {
    if (picked.length === 0 || busy.current) return;
    busy.current = true;
    stop.current = false;
    const files = picked.slice(0, photoPlatform.maxBatch);
    const day = tripDayNumber(trip, date) ?? 1;
    const thresholds = thresholdsFromPreferences(photoMatch);
    const known = new Set(store.getState().photos.map((photo) => photo.hash));
    const ids: string[] = [];
    let failed = 0;
    let twice = 0;
    for (const [index, file] of files.entries()) {
      if (stop.current) break;
      setProgress({ day, done: index, total: files.length });
      try {
        const result = await photoPlatform.analyse(file);
        if (!result.ok) {
          failed += 1;
        } else if (known.has(result.photo.hash)) {
          twice += 1;
        } else {
          known.add(result.photo.hash);
          const item = onDay(resolveItem(newItem(`day${index}`, file.name), result.photo, trip, thresholds, undefined), date);
          const rendition = await photoPlatform.render(result.photo.file);
          const meta = toPhotoMeta(item, trip.id, { id: newId('ph'), createdAt: getNow().toISOString() }, { width: rendition.width, height: rendition.height, bytes: rendition.full.size });
          await store.addPhoto(meta, { full: rendition.full, thumb: rendition.thumb });
          // addPhoto는 저장 공간이 모자라도 예외 없이 되돌리기만 해요 → 실제로 남았는지 봐요
          if (store.getState().photos.some((photo) => photo.id === meta.id)) ids.push(meta.id);
          else failed += 1;
        }
      } catch {
        failed += 1;
      }
      await yieldToUi();
    }
    try {
      photoPlatform.release(picked);
    } catch {
      /* 앱이 다음 고르기·시작 때 지워요 */
    }
    busy.current = false;
    setProgress(null);
    const again = twice > 0 ? ` 이미 있는 사진 ${twice}장은 뺐어요.` : '';
    if (ids.length > 0) toast.undo(`${day}일 차에 사진 ${ids.length}장을 넣었어요.${again}`, () => store.removePhotos(ids, 0));
    else if (twice > 0) toast.show({ message: twice === 1 ? '이미 다이어리에 있는 사진이에요.' : `${twice}장 모두 이미 다이어리에 있는 사진이에요.` });
    if (failed > 0) toast.error(`${failed}장은 넣지 못했어요. 사진 파일인지, 저장 공간이 넉넉한지 확인해 주세요.`);
    else if (picked.length > files.length) toast.error(`한 번에 ${files.length}장까지 넣어요. 나머지는 다음에 골라 주세요.`);
  };

  const pick = (date: LocalDate) =>
    void photoPlatform.pick().then(
      (files) => save(files, date),
      (error: unknown) => toast.error(pickFailureMessage(error) ?? '사진 선택 창을 열지 못했어요. 잠시 뒤 다시 눌러 주세요.'),
    );
  const permit = (photos: 'granted' | 'denied') => store.updatePreferences((current) => ({ ...current, permissions: { ...current.permissions, photos } }));

  return {
    add: (date) => {
      if (busy.current) return;
      if (permissions.photos === 'granted') pick(date);
      else setAsking(date);
    },
    dialogs: (
      <>
        <PhotoConsentDialog
          open={asking !== null}
          canDrop={false}
          onAccept={() => {
            const date = asking;
            setAsking(null);
            permit('granted');
            if (date) pick(date);
          }}
          onDecline={() => {
            setAsking(null);
            permit('denied');
          }}
        />
        <Dialog
          open={progress !== null}
          onClose={() => (stop.current = true)}
          title={`${progress?.day ?? 1}일 차에 사진 넣는 중`}
          actions={
            <Button variant="quiet" onClick={() => (stop.current = true)}>
              여기까지만 넣기
            </Button>
          }
        >
          <div className={styles.progressBox}>
            <p className={styles.progressText} aria-live="polite">
              {Math.min((progress?.done ?? 0) + 1, progress?.total ?? 1)} / {progress?.total ?? 1}장
            </p>
            <progress className={styles.progress} max={progress?.total ?? 1} value={progress?.done ?? 0} aria-label="사진 넣기 진행" />
          </div>
        </Dialog>
      </>
    ),
  };
}
