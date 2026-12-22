import { useMemo, useRef, useState } from 'react';
import { useStore } from '@/data/hooks';
import type { LocalDate } from '@/domain/date';
import { type AutoPins, CITY_PIN, type PhotoSpot, SPOT_PIN, importOrder, needsPinTime, photoClock, pinFor, pinPlaceOptions, placeTimeOn, spotOfPin, spreadTime, tripCityPoint } from '@/domain/photoRoutePin';
import type { PhotoMeta, PhotoRoutePin, Trip } from '@/domain/types';
import { Button, Cover, Dialog, Note, SelectField, TimePicker, useToast } from '@/ui';
import styles from './diary.module.css';

/** 목록에 없는 위치(지운 장소·사진의 자리)로 그려 둔 사진: 지금 위치 그대로 */
const KEEP_PIN = '__keep';

const KEEP_OPTION = { value: KEEP_PIN, label: '지금 그려진 위치 그대로' };

interface Row {
  /** 고른 값: 장소 id · CITY_PIN · SPOT_PIN+사진 id · KEEP_PIN · '' (위치 없음) */
  choice: string;
  time: string;
  source: PhotoRoutePin['source'];
}

/** 핀이 가리키는 선택지 */
function choiceOf(pin: PhotoRoutePin | undefined, trip: Trip, spots: readonly PhotoSpot[]): string {
  if (!pin) return '';
  if (pin.placeId && trip.places.some((place) => place.id === pin.placeId)) return pin.placeId;
  if (pin.approx) return CITY_PIN;
  const spot = spotOfPin(pin, spots);
  return spot ? `${SPOT_PIN}${spot.id}` : KEEP_PIN;
}

function samePin(a: PhotoRoutePin | undefined, b: PhotoRoutePin | undefined): boolean {
  if (!a || !b) return !a && !b;
  return a.lat === b.lat && a.lng === b.lng && a.placeId === b.placeId && a.time === b.time && !a.approx === !b.approx && a.source === b.source;
}

/**
 * 사진 동선 "직접 그리기 / 자동 그리기" 창: EXIF 위치가 없는 사진마다 찍은 곳(담은 장소·위치 있는 다른 사진과 같은 곳·장소 모름)을 골라요.
 * 촬영 시각이 없는 사진은 시각을 비워 두면 일정 시각이나 순서대로 놓아요. 자동 그리기는 같은 창을 제안으로 채워 열어요 — 저장을 눌러야 저장돼요.
 * EXIF 칸(lat·lng·takenAt)은 건드리지 않고 routePin(과 자동 묶음 stopId)만 바꿔요.
 */
export function RouteDrawDialog({
  trip,
  date,
  targets,
  spots,
  suggested,
  onClose,
}: {
  trip: Trip;
  date: LocalDate;
  /** 그 날 EXIF 위치가 없는 사진 */
  targets: readonly PhotoMeta[];
  /** 그 날 위치가 있는 사진이 모인 자리 */
  spots: readonly PhotoSpot[];
  /** 자동 그리기 제안 (없으면 직접 그리기: 지금 저장된 값으로 열어요) */
  suggested?: AutoPins;
  onClose: () => void;
}) {
  const store = useStore();
  const toast = useToast();
  const places = useMemo(() => pinPlaceOptions(trip, date), [trip, date]);
  /** 창을 열 때의 핀: 찍은 곳을 바꾸지 않은 사진은 이 위치를 그대로 써요 */
  const [opened] = useState(() => new Map(targets.map((photo) => [photo.id, suggested?.pins[photo.id] ?? photo.routePin])));
  const [rows, setRows] = useState<Record<string, Row>>(() =>
    Object.fromEntries(
      targets.map((photo) => {
        const pin = opened.get(photo.id);
        return [photo.id, { choice: choiceOf(pin, trip, spots), time: pin?.time ?? '', source: pin?.source ?? 'manual' }];
      }),
    ),
  );
  const [edited, setEdited] = useState(false);
  const submitting = useRef(false);
  const city = useMemo(() => tripCityPoint(trip), [trip]);
  const options = useMemo(() => {
    const listed = new Set(places.map(({ place }) => place.id));
    return [
      { value: '', label: '위치 없음' },
      ...places.map(({ place, approx }) => ({ value: place.id, label: approx ? `${place.name} (위치는 ${city ? '도시로 추정' : '모름'})` : place.name })),
      // 담은 장소로 이어진 자리는 위 장소와 같은 곳이라 다시 보여 주지 않아요
      ...spots.filter((spot) => !spot.placeId || !listed.has(spot.placeId)).map((spot) => ({ value: `${SPOT_PIN}${spot.id}`, label: `${spot.time}에 찍은 사진과 같은 곳` })),
      { value: CITY_PIN, label: city?.name ? `장소 모름 · ${city.name} 어딘가` : '장소 모름 · 순서만 그리기' },
    ];
  }, [places, spots, city]);

  const change = (id: string, patch: Partial<Row>) => {
    setRows((current) => ({ ...current, [id]: { ...(current[id] as Row), ...patch, source: 'manual' } }));
    setEdited(true);
  };

  const timeOf = (choice: string | undefined) => (choice?.startsWith(SPOT_PIN) ? spots.find((spot) => `${SPOT_PIN}${spot.id}` === choice)?.time : placeTimeOn(trip, choice, date));
  const kept = (photo: PhotoMeta) => choiceOf(opened.get(photo.id), trip, spots) === KEEP_PIN;

  /** 고른 곳의 핀 (시각 빼고). 찍은 곳을 바꾸지 않았으면 열 때의 위치 그대로 */
  const placed = (photo: PhotoMeta, row: Row): PhotoRoutePin | undefined => {
    if (!row.choice) return undefined;
    const pin = opened.get(photo.id);
    if (!pin || choiceOf(pin, trip, spots) !== row.choice) return pinFor(trip, row.choice, row.source, spots);
    return { ...(pin.lat !== undefined && pin.lng !== undefined ? { lat: pin.lat, lng: pin.lng } : {}), ...(pin.placeId ? { placeId: pin.placeId } : {}), ...(pin.approx ? { approx: true } : {}), source: row.source };
  };

  const submit = () => {
    if (submitting.current) return;
    const changes: { photo: PhotoMeta; pin: PhotoRoutePin | undefined; stopId: string | undefined }[] = [];
    // 시각을 고르지 않은 시각 없는 사진: 같은 곳으로 고른 사진의 시각·그 장소의 그 날 일정 시각 → 없으면 가져온 순서대로 09:00~21:00에 고르게
    const spread = targets.filter((photo) => needsPinTime(photo) && rows[photo.id]?.choice && !rows[photo.id]?.time && !timeOf(rows[photo.id]?.choice)).sort(importOrder);
    for (const photo of targets) {
      const row = rows[photo.id] as Row;
      const base = placed(photo, row);
      const time = needsPinTime(photo) ? row.time || timeOf(row.choice) || spreadTime(spread.indexOf(photo), spread.length) : undefined;
      const pin: PhotoRoutePin | undefined = base ? { ...base, ...(time ? { time } : {}) } : undefined;
      // 제안 그대로면 제안한 머문 곳에, 나머지는 새 위치와 시각으로 다시 묶어요
      const stopId = pin?.source === 'auto' ? suggested?.stops[photo.id] : undefined;
      if (samePin(pin, photo.routePin) && (!stopId || stopId === photo.stopId)) continue;
      changes.push({ photo, pin, stopId });
    }
    if (changes.length === 0) {
      onClose();
      return;
    }
    submitting.current = true;
    try {
      for (const { photo, pin, stopId } of changes) store.updatePhoto(photo.id, { routePin: pin, stopId });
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
        for (const { photo } of changes) store.updatePhoto(photo.id, { routePin: photo.routePin, stopId: photo.stopId });
      },
    });
    onClose();
  };

  return (
    <Dialog
      open
      onClose={onClose}
      unsaved={edited}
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
            ? '가까운 시각에 찍은 위치 있는 사진, 방문 기록, 일정 순으로 믿을 만한 곳을 골라 두었어요. 근거가 없는 사진은 "장소 모름"으로 두고 순서만 그려요. 확인하고 고친 뒤 저장해 주세요. 그린 위치는 추정이라 동선에 "자동 그림"으로 보여요.'
            : '위치 정보가 없는 사진마다 찍은 곳을 골라 주세요. 모르면 "장소 모름"을 골라도 돼요. 촬영 시각이 없는 사진은 시각을 비워 두면 그 장소의 일정 시각이나 순서대로 놓아요. 그린 위치는 추정이라 동선에 "직접 그림"으로 보여요. 사진 파일의 정보는 바꾸지 않아요.'}
        </Note>
        <ul className={styles.drawList}>
          {targets.map((photo, index) => {
            const row = rows[photo.id] as Row;
            const clock = photoClock(photo);
            const needsTime = needsPinTime(photo);
            return (
              <li key={photo.id} className={styles.drawRow}>
                <span className={styles.drawThumb}>
                  <Cover src={`photo:${photo.id}`} seed={photo.id} variant="thumb" alt="" />
                </span>
                <div className={styles.drawFields}>
                  <span className={styles.drawMeta}>
                    사진 {index + 1} · {clock ? `${clock} 촬영` : '촬영 시각 없음'}
                    {row.choice && row.source === 'auto' ? ' · 자동 제안' : ''}
                  </span>
                  <SelectField label={`사진 ${index + 1} 찍은 곳`} hideLabel value={row.choice} options={kept(photo) ? [...options, KEEP_OPTION] : options} onChange={(value) => change(photo.id, { choice: value })} />
                  {row.choice && needsTime ? <TimePicker label={`사진 ${index + 1} 시각`} value={row.time} onChange={(value) => change(photo.id, { time: value })} hint="비워 두면 일정 시각이나 순서대로 놓아요" /> : null}
                </div>
              </li>
            );
          })}
        </ul>
      </form>
    </Dialog>
  );
}
