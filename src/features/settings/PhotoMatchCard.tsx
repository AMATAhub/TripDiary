import { useState } from 'react';
import { Crosshair } from 'lucide-react';
import { usePreferences, useStore } from '@/data/hooks';
import { PHOTO_MATCH_LIMITS } from '@/domain/types';
import { Button, Card, CardHead, Chip, TextField } from '@/ui';
import { useSkin } from '@/parts';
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

/** 자주 쓰는 값 칩(새 디자인): 누르면 바로 저장해요. 그 밖의 값은 아래 숫자 칸에 써요. */
const PRESETS: Record<Key, readonly { value: number; label: string }[]> = {
  distanceM: [
    { value: 50, label: '50m' },
    { value: 150, label: '150m' },
    { value: 500, label: '500m' },
  ],
  minutes: [
    { value: 30, label: '30분' },
    { value: 90, label: '90분' },
    { value: 180, label: '3시간' },
  ],
};

function PresetChips({ field, title, value, onCommit }: { field: Key; title: string; value: number; onCommit: (value: number) => void }) {
  return (
    <div className={styles.presetRow} role="group" aria-label={`${title} 자주 쓰는 값`}>
      <span className={styles.matchLabel} aria-hidden="true">
        {title}
      </span>
      {PRESETS[field].map((preset) => (
        <button key={preset.value} type="button" className={styles.toggleChip} aria-pressed={preset.value === value} onClick={() => onCommit(preset.value)}>
          {preset.label}
        </button>
      ))}
    </div>
  );
}

/** 사진 연결 기준 (원본 "사진 매칭 기준"): 다이어리 사진 가져오기가 장소·일정에 자동으로 붙이는 거리와 시간 */
export function PhotoMatchCard() {
  const store = useStore();
  const { photoMatch } = usePreferences();
  const isDefault = photoMatch.distanceM === PHOTO_MATCH_LIMITS.distanceM.default && photoMatch.minutes === PHOTO_MATCH_LIMITS.minutes.default;
  const update = (patch: Partial<typeof photoMatch>) => store.updatePreferences((p) => ({ ...p, photoMatch: { ...p.photoMatch, ...patch } }));
  // 새 디자인(조각 settings.nav): 숫자 두 개를 막대로 보여 주고, 입력 칸은 "바꾸기"를 눌렀을 때만 펼쳐요
  const tripi = useSkin('settings.nav') === 'tripi';
  const [editing, setEditing] = useState(false);

  const fields = (
    <>
      <div className={styles.twoCols}>
        <LimitField field="distanceM" label="장소와의 거리" unit="m" value={photoMatch.distanceM} onCommit={(distanceM) => update({ distanceM })} />
        <LimitField field="minutes" label="촬영 시각 차이" unit="분" value={photoMatch.minutes} onCommit={(minutes) => update({ minutes })} />
      </div>
      <div className={styles.actions}>
        <Button size="sm" variant="quiet" disabled={isDefault} onClick={() => update({ distanceM: PHOTO_MATCH_LIMITS.distanceM.default, minutes: PHOTO_MATCH_LIMITS.minutes.default })}>
          기본값으로 (150m · 90분)
        </Button>
      </div>
    </>
  );

  if (tripi) {
    const bars = [
      { key: 'distanceM', label: '장소 거리', value: photoMatch.distanceM, text: `${photoMatch.distanceM}m` },
      { key: 'minutes', label: '시간 차이', value: photoMatch.minutes, text: `${photoMatch.minutes}분` },
    ] as const;
    return (
      <Card labelledBy="set-photo-match">
        <CardHead icon={Crosshair} title="사진 연결 기준" id="set-photo-match" right={<Chip>{photoMatch.distanceM}m · {photoMatch.minutes}분</Chip>} />
        <div className={styles.stack}>
          <p className={styles.desc}>사진을 가져올 때 이 기준 안에 드는 장소·일정이 하나뿐일 때만 자동으로 붙여요. 여러 곳이면 직접 골라요.</p>
          {/* 막대 길이 = 지금 값 / 고를 수 있는 가장 큰 값. 숫자는 글자로도 보여요 */}
          <ul className={styles.matchBars} aria-label="지금 기준">
            {bars.map((bar) => (
              <li key={bar.key} className={styles.matchBar}>
                <span className={styles.matchLabel}>{bar.label}</span>
                <span className={styles.matchTrack} aria-hidden="true">
                  <span className={styles.matchFill} style={{ width: `${Math.max(3, Math.min(100, (bar.value / PHOTO_MATCH_LIMITS[bar.key].max) * 100))}%` }} />
                </span>
                <b className={styles.matchValue}>{bar.text}</b>
              </li>
            ))}
          </ul>
          <div className={styles.actions}>
            <Button size="sm" variant="quiet" aria-expanded={editing} aria-controls="set-photo-match-edit" aria-label={editing ? '사진 연결 기준 접기' : '사진 연결 기준 바꾸기'} onClick={() => setEditing((open) => !open)}>
              {editing ? '접기' : '바꾸기'}
            </Button>
          </div>
          <div className={styles.stack} id="set-photo-match-edit" hidden={!editing}>
            <PresetChips field="distanceM" title="장소 거리" value={photoMatch.distanceM} onCommit={(distanceM) => update({ distanceM })} />
            <PresetChips field="minutes" title="시간 차이" value={photoMatch.minutes} onCommit={(minutes) => update({ minutes })} />
            {fields}
          </div>
        </div>
      </Card>
    );
  }

  return (
    <Card labelledBy="set-photo-match">
      <CardHead icon={Crosshair} title="사진 연결 기준" id="set-photo-match" right={<Chip>{photoMatch.distanceM}m · {photoMatch.minutes}분</Chip>} />
      <div className={styles.stack}>
        <p className={styles.desc}>사진을 가져올 때 이 기준 안에 드는 장소·일정이 하나뿐일 때만 자동으로 붙여요. 여러 곳이면 직접 골라요.</p>
        {fields}
      </div>
    </Card>
  );
}
