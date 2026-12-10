import { useMemo, useRef, useState } from 'react';
import { useStore } from '@/data/hooks';
import type { LocalDate } from '@/domain/date';
import { photoClock, pinPlaceOptions } from '@/domain/photoRoutePin';
import type { PhotoMeta, PhotoRoutePin, Trip } from '@/domain/types';
import { Button, Cover, Dialog, Note, SelectField, TimePicker, useToast } from '@/ui';
import styles from './diary.module.css';

interface Row {
  placeId: string;
  time: string;
  source: PhotoRoutePin['source'];
}

function rowOf(pin: PhotoRoutePin | undefined): Row {
  return { placeId: pin?.placeId ?? '', time: pin?.time ?? '', source: pin?.source ?? 'manual' };
}

/**
 * 사진 동선 "직접 그리기 / 자동 그리기" 창: EXIF 위치가 없는 사진마다 담은 장소(좌표 있는 곳)를 골라요.
 * 촬영 시각이 없는 사진은 시각도 골라야 동선에 놓여요. 자동 그리기는 같은 창을 제안으로 채워 열어요 — 저장을 눌러야 저장돼요.
 * EXIF 칸(lat·lng·takenAt)은 건드리지 않고 routePin만 바꿔요.
 */
export function RouteDrawDialog({
  trip,
  date,
  targets,
  suggested,
  onClose,
}: {
  trip: Trip;
  date: LocalDate;
  /** 그 날 EXIF 위치가 없는 사진 */
  targets: readonly PhotoMeta[];
  /** 자동 그리기 제안 (없으면 직접 그리기: 지금 저장된 값으로 열어요) */
  suggested?: Record<string, PhotoRoutePin>;
  onClose: () => void;
}) {
  const store = useStore();
  const toast = useToast();
  const places = useMemo(() => pinPlaceOptions(trip, date), [trip, date]);
  const [rows, setRows] = useState<Record<string, Row>>(() => Object.fromEntries(targets.map((photo) => [photo.id, rowOf(suggested?.[photo.id] ?? photo.routePin)])));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const submitting = useRef(false);
  const options = useMemo(() => [{ value: '', label: '위치 없음' }, ...places.map((place) => ({ value: place.id, label: place.name }))], [places]);

  const change = (id: string, patch: Partial<Row>) => {
    setRows((current) => ({ ...current, [id]: { ...(current[id] as Row), ...patch, source: 'manual' } }));
    setErrors((current) => {
      const rest = { ...current };
      delete rest[id];
      return rest;
    });
  };

  const submit = () => {
    if (submitting.current) return;
    const nextErrors: Record<string, string> = {};
    const changes: { photo: PhotoMeta; pin: PhotoRoutePin | undefined }[] = [];
    for (const photo of targets) {
      const row = rows[photo.id] as Row;
      const place = places.find((item) => item.id === row.placeId);
      const needsTime = !photoClock(photo) && photo.instant === undefined;
      if (place && needsTime && !row.time) {
        nextErrors[photo.id] = '촬영 시각이 없는 사진이라 시각을 골라 주세요.';
        continue;
      }
      const pin: PhotoRoutePin | undefined = place ? { lat: place.lat, lng: place.lng, placeId: place.id, source: row.source, ...(needsTime && row.time ? { time: row.time } : {}) } : undefined;
      if (JSON.stringify(pin ?? null) !== JSON.stringify(photo.routePin ?? null)) changes.push({ photo, pin });
    }
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }
    if (changes.length === 0) {
      onClose();
      return;
    }
    submitting.current = true;
    try {
      for (const { photo, pin } of changes) store.updatePhoto(photo.id, { routePin: pin });
    } catch {
      submitting.current = false;
      toast.error('동선을 저장하지 못했어요. 다시 시도해 주세요.');
      return;
    }
    const drawn = changes.filter((change) => change.pin).length;
    toast.show({
      message: drawn > 0 ? `사진 ${drawn}장의 위치를 동선에 그렸어요.` : `사진 ${changes.length}장을 위치 없음으로 되돌렸어요.`,
      actionLabel: '되돌리기',
      onAction: () => {
        for (const { photo } of changes) store.updatePhoto(photo.id, { routePin: photo.routePin });
      },
    });
    onClose();
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={suggested ? '자동 그리기' : '직접 그리기'}
      actions={
        <>
          <Button variant="quiet" onClick={onClose}>
            취소
          </Button>
          <Button variant="primary" onClick={submit}>
            동선 저장
          </Button>
        </>
      }
    >
      <form
        className={styles.form}
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <Note>
          {suggested
            ? '그 날 일정·방문 기록의 시각에 맞춰 장소를 골라 두었어요. 확인하고 고친 뒤 저장해 주세요. 그린 위치는 추정이라 동선에 "자동 그림"으로 보여요.'
            : '위치 정보가 없는 사진마다 찍은 곳을 담은 장소에서 골라 주세요. 그린 위치는 추정이라 동선에 "직접 그림"으로 보여요. 사진 파일의 위치 정보는 바꾸지 않아요.'}
        </Note>
        {places.length === 0 ? <Note>좌표가 있는 담은 장소가 없어요. 계획에서 장소를 먼저 담아 주세요.</Note> : null}
        <ul className={styles.drawList}>
          {targets.map((photo, index) => {
            const row = rows[photo.id] as Row;
            const clock = photoClock(photo);
            const needsTime = !clock && photo.instant === undefined;
            return (
              <li key={photo.id} className={styles.drawRow}>
                <span className={styles.drawThumb}>
                  <Cover src={`photo:${photo.id}`} seed={photo.id} variant="thumb" alt="" />
                </span>
                <div className={styles.drawFields}>
                  <span className={styles.drawMeta}>
                    사진 {index + 1} · {clock ? `${clock} 촬영` : '촬영 시각 없음'}
                    {row.placeId && row.source === 'auto' ? ' · 자동 제안' : ''}
                  </span>
                  <SelectField label={`사진 ${index + 1} 찍은 곳`} hideLabel value={row.placeId} options={options} onChange={(value) => change(photo.id, { placeId: value })} />
                  {row.placeId && needsTime ? <TimePicker label={`사진 ${index + 1} 시각`} value={row.time} onChange={(value) => change(photo.id, { time: value })} /> : null}
                  {errors[photo.id] ? <Note tone="error">{errors[photo.id]}</Note> : null}
                </div>
              </li>
            );
          })}
        </ul>
      </form>
    </Dialog>
  );
}
