import { type FormEvent, useState } from 'react';
import { PLACE_CATEGORIES, type PlaceCategory, type Trip } from '@/domain/types';
import { type PlaceCandidate, manualCandidate } from '@/platform/places';
import { Button, SelectField, TextField } from '@/ui';
import styles from './plan.module.css';

function parseCoord(value: string): number | undefined | null {
  if (value.trim() === '') return undefined;
  const parsed = Number(value.replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : null;
}

/** "직접 입력": 이름만 있으면 담을 수 있어요. 좌표를 넣으면 지도와 이동 시간 추정에 써요. */
export function ManualPlaceForm({ trip, onSubmit, onCancel }: { trip: Trip; onSubmit: (candidate: PlaceCandidate) => void; onCancel: () => void }) {
  const [name, setName] = useState('');
  const [category, setCategory] = useState<PlaceCategory>('기타');
  const [stay, setStay] = useState('60');
  const [lat, setLat] = useState('');
  const [lng, setLng] = useState('');
  const [errors, setErrors] = useState<{ name?: string; coords?: string; stay?: string }>({});

  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    const next: typeof errors = {};
    const latValue = parseCoord(lat);
    const lngValue = parseCoord(lng);
    const stayValue = Number(stay);
    if (!name.trim()) next.name = '장소 이름을 입력해 주세요.';
    if (latValue === null || lngValue === null || (latValue === undefined) !== (lngValue === undefined)) next.coords = '위도와 경도를 둘 다 숫자로 넣거나 둘 다 비워 주세요.';
    else if (latValue !== undefined && lngValue !== undefined && (Math.abs(latValue) > 90 || Math.abs(lngValue) > 180)) next.coords = '위도는 -90~90, 경도는 -180~180 사이예요.';
    if (!Number.isFinite(stayValue) || stayValue < 10 || stayValue > 720) next.stay = '10~720분 사이로 입력해 주세요.';
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    onSubmit(
      manualCandidate({
        name: name.trim(),
        city: trip.destinations[0]?.city ?? '',
        category,
        lat: latValue ?? undefined,
        lng: lngValue ?? undefined,
        stayMinutes: stayValue,
      }),
    );
  };

  return (
    <form className={styles.manualForm} onSubmit={submit} aria-label="직접 입력">
      <TextField label="장소 이름" value={name} onChange={setName} onEnter={submit} maxLength={80} error={errors.name} autoFocus />
      <div className={styles.fieldRow}>
        <SelectField label="분류" value={category} onChange={(value) => setCategory(value as PlaceCategory)} options={PLACE_CATEGORIES.map((item) => ({ value: item, label: item }))} />
        <TextField label="머무는 시간 (분)" type="number" inputMode="numeric" min={10} max={720} step={10} value={stay} onChange={setStay} onEnter={submit} error={errors.stay} />
      </div>
      <div className={styles.fieldRow}>
        <TextField label="위도 (선택)" inputMode="decimal" value={lat} onChange={setLat} onEnter={submit} placeholder="35.0116" error={errors.coords} />
        <TextField label="경도 (선택)" inputMode="decimal" value={lng} onChange={setLng} onEnter={submit} placeholder="135.7681" />
      </div>
      <p className={styles.fineNote}>좌표가 없으면 지도에 보이지 않고, 이동 시간은 기본 추정(20분)으로 계산해요. 영업시간은 담은 뒤 확인해서 넣을 수 있어요.</p>
      <div className={styles.formActions}>
        <Button variant="quiet" size="sm" onClick={onCancel}>
          닫기
        </Button>
        <Button variant="primary" size="sm" type="submit">
          가고 싶은 곳에 담기
        </Button>
      </div>
    </form>
  );
}
