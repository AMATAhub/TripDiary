import { useMemo, useRef, useState } from 'react';
import { haversineKm } from '@/domain/geo';
import { LIMITS, type PhotoMeta, type Trip } from '@/domain/types';
import { Button, Dialog, Note, SelectField, TextField } from '@/ui';
import { useDiaryActions } from './useDiaryActions';
import styles from './diary.module.css';

export interface StopNameTarget {
  photoIds: readonly string[];
  lat: number;
  lng: number;
  /** "20:09–20:10" */
  time: string;
  /** 위치를 몰라 도시에 자리만 잡은 곳 (거리를 말하지 않아요) */
  approx?: boolean;
}

/**
 * 사진 동선의 "이름 없는 곳"에 이름 붙이기: 새 이름을 적거나 담은 장소에서 골라요(가까운 곳부터).
 * 그 머문 곳의 사진이 모두 그 장소로 연결돼요.
 */
export function StopNameDialog({ trip, stop, photos, onClose }: { trip: Trip; stop: StopNameTarget; photos: readonly PhotoMeta[]; onClose: () => void }) {
  const actions = useDiaryActions(trip);
  const [name, setName] = useState('');
  const [placeId, setPlaceId] = useState('');
  const [error, setError] = useState<string>();
  const submitting = useRef(false);

  const options = useMemo(() => {
    const near = trip.places
      .map((place) => ({ place, meters: !stop.approx && place.lat !== undefined && place.lng !== undefined ? Math.round(haversineKm(stop, { lat: place.lat, lng: place.lng }) * 1000) : undefined }))
      .sort((a, b) => (a.meters ?? Infinity) - (b.meters ?? Infinity));
    return [
      { value: '', label: '새 이름으로 정하기' },
      ...near.map(({ place, meters }) => ({ value: place.id, label: meters !== undefined ? `${place.name} · ${meters >= 1000 ? `${Math.round(meters / 100) / 10}km` : `${meters}m`}` : place.name })),
    ];
  }, [trip.places, stop]);

  const submit = () => {
    if (submitting.current) return;
    if (!placeId && !name.trim()) {
      setError('이름을 적거나 담은 장소를 골라 주세요.');
      return;
    }
    submitting.current = true;
    const saved = actions.nameStop(stop, photos, placeId ? { placeId } : { name });
    if (saved) onClose();
    else submitting.current = false;
  };

  return (
    <Dialog
      open
      onClose={onClose}
      unsaved={!!placeId || !!name.trim()}
      title="머문 곳 이름 정하기"
      actions={
        <>
          <Button variant="quiet" onClick={onClose}>
            취소
          </Button>
          <Button variant="primary" onClick={submit}>
            이름 저장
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
          {stop.time} · 사진 {stop.photoIds.length}장이 이 이름으로 묶여요. 새 이름은 이 여행의 담은 장소에도 들어가요.
        </Note>
        {trip.places.length > 0 ? <SelectField label="담은 장소에서 고르기" value={placeId} options={options} onChange={(value) => { setPlaceId(value); setError(undefined); }} /> : null}
        {placeId ? null : (
          <TextField
            label="머문 곳 이름"
            value={name}
            maxLength={LIMITS.placeName}
            autoFocus
            error={error}
            onChange={(value) => {
              setName(value);
              setError(undefined);
            }}
            onEnter={submit}
          />
        )}
      </form>
    </Dialog>
  );
}
