import { useState } from 'react';
import { usePreferences, useStore } from '@/data/hooks';
import { PHOTO_MATCH_LIMITS } from '@/domain/types';
import { TextField } from '@/ui';
import styles from './settings.module.css';

type Key = keyof typeof PHOTO_MATCH_LIMITS;

/** 숫자 입력: 쓰는 동안은 화면에만 두고, 칸을 벗어나거나 Enter를 누르면 범위 안으로 맞춰 저장해요. 빈 칸·문자는 저장하지 않아요. */
function LimitField({ field, label, unit, value, onCommit }: { field: Key; label: string; unit: string; value: number; onCommit: (value: number) => void }) {
  const limits = PHOTO_MATCH_LIMITS[field];
  const [draft, setDraft] = useState(String(value));
  const [source, setSource] = useState(value);
  const [note, setNote] = useState<string | undefined>();
  if (source !== value) {
    setSource(value);
    setDraft(String(value));
  }
  const commit = () => {
    const parsed = Number(draft);
    if (draft.trim() === '' || !Number.isFinite(parsed)) {
      setDraft(String(value));
      setNote(`숫자로 입력해 주세요. ${value}${unit} 그대로예요.`);
      return;
    }
    const clamped = Math.min(limits.max, Math.max(limits.min, Math.round(parsed)));
    setDraft(String(clamped));
    setNote(clamped !== parsed ? `${limits.min}~${limits.max}${unit} 사이로 맞췄어요.` : undefined);
    if (clamped !== value) onCommit(clamped);
  };
  return (
    <TextField
      label={`${label} (${unit})`}
      type="number"
      inputMode="numeric"
      min={limits.min}
      max={limits.max}
      value={draft}
      onChange={(next) => {
        setDraft(next);
        setNote(undefined);
      }}
      onBlur={commit}
      onEnter={commit}
      hint={note ?? `${limits.min}~${limits.max}${unit} · 기본 ${limits.default}${unit}`}
    />
  );
}

interface Preset {
  value: number;
  label: string;
}

/** 거리·시간 고르기 칩. 미리 정한 값 중에서 고르고, 그 밖의 값은 "직접"으로 숫자를 써요(범위는 그대로 10~2000m·1~720분). */
const DISTANCE_PRESETS: readonly Preset[] = [
  { value: 50, label: '50m' },
  { value: 150, label: '150m' },
  { value: 500, label: '500m' },
];
const MINUTE_PRESETS: readonly Preset[] = [
  { value: 30, label: '30분' },
  { value: 90, label: '90분' },
  { value: 180, label: '3시간' },
];

function PresetField({ field, title, unit, presets, value, onCommit }: { field: Key; title: string; unit: string; presets: readonly Preset[]; value: number; onCommit: (value: number) => void }) {
  const preset = presets.some((item) => item.value === value);
  const [custom, setCustom] = useState(false);
  const manual = custom || !preset;
  return (
    <div className={styles.matchField}>
      <p className={styles.rowTitle} id={`photo-match-${field}`}>
        {title}
      </p>
      <div className={styles.presetGrid} role="group" aria-labelledby={`photo-match-${field}`}>
        {presets.map((item) => (
          <button
            key={item.value}
            type="button"
            className={styles.toggleChip}
            aria-pressed={!manual && item.value === value}
            onClick={() => {
              setCustom(false);
              onCommit(item.value);
            }}
          >
            {item.label}
          </button>
        ))}
        <button type="button" className={styles.toggleChip} aria-pressed={manual} onClick={() => setCustom(true)}>
          직접
        </button>
      </div>
      {manual ? <LimitField field={field} label={title} unit={unit} value={value} onCommit={onCommit} /> : null}
    </div>
  );
}

/**
 * 사진 연결 기준 (원본 "사진 매칭 기준"): 다이어리 사진 가져오기가 장소·일정에 자동으로 붙이는 거리와 시간.
 * 권한 카드 안 사진 줄 아래에 이어 붙는 구역이에요(따로 카드를 두지 않아요).
 */
export function PhotoMatchCard() {
  const store = useStore();
  const { photoMatch } = usePreferences();
  const update = (patch: Partial<typeof photoMatch>) => store.updatePreferences((p) => ({ ...p, photoMatch: { ...p.photoMatch, ...patch } }));

  return (
    <section className={styles.matchBox} aria-labelledby="set-photo-match">
      <h3 className={styles.matchTitle} id="set-photo-match">
        사진 연결 기준
      </h3>
      <p className={styles.desc}>이 안에 드는 장소·일정이 하나뿐일 때만 사진을 자동으로 붙여요.</p>
      <PresetField field="distanceM" title="장소와의 거리" unit="m" presets={DISTANCE_PRESETS} value={photoMatch.distanceM} onCommit={(distanceM) => update({ distanceM })} />
      <PresetField field="minutes" title="촬영 시각 차이" unit="분" presets={MINUTE_PRESETS} value={photoMatch.minutes} onCommit={(minutes) => update({ minutes })} />
    </section>
  );
}
