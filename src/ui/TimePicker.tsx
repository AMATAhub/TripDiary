import { useId, useState } from 'react';
import { Clock3 } from 'lucide-react';
import { cx } from './primitives';
import styles from './ui.module.css';

const HOURS_12 = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] as const;
const MINUTES = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55] as const;
const pad = (value: number) => String(value).padStart(2, '0');

/** "21:05" → "오후 9:05" */
export function formatTime12(value: string): string {
  if (!/^\d{2}:\d{2}$/.test(value)) return '시각 고르기';
  const hour = Number(value.slice(0, 2));
  const minute = value.slice(3, 5);
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${hour < 12 ? '오전' : '오후'} ${h12}:${minute}`;
}

/**
 * 타이핑 없이 누르기로 시각 고르기: 오전·오후 → 시(12, 1~11) → 분(5분 단위 00~55).
 * 단추를 누르면 바로 아래에 고르는 칸이 펼쳐지고, 고를 때마다 값이 바뀌어요. "적용"을 누르면 접어요.
 * 값은 24시간 "HH:MM"이에요 (오전 12시 = 00시, 오후 12시 = 12시).
 */
export function TimePicker({ label, value, onChange, onDone, hint, id: idProp, defaultOpen = false }: { label: string; value: string; onChange: (value: string) => void; /** "적용"을 눌러 접을 때 */ onDone?: () => void; hint?: string; id?: string; /** 처음부터 고르는 칸을 펴 둬요 */ defaultOpen?: boolean }) {
  const auto = useId();
  const id = idProp ?? auto;
  const panelId = `${id}-panel`;
  const [open, setOpen] = useState(defaultOpen);
  const valid = /^\d{2}:\d{2}$/.test(value);
  const hour = valid ? Number(value.slice(0, 2)) : 9;
  const minute = valid ? Number(value.slice(3, 5)) : 0;
  const pm = hour >= 12;
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  const set = (nextPm: boolean, nextH12: number, nextMinute: number) => onChange(`${pad((nextH12 % 12) + (nextPm ? 12 : 0))}:${pad(nextMinute)}`);

  return (
    <div className={styles.timePicker}>
      <span className={styles.fieldLabel} id={`${id}-label`}>
        {label}
      </span>
      <button type="button" id={id} className={cx(styles.timePickerButton, open && styles.timePickerButtonOpen)} aria-expanded={open} aria-controls={panelId} aria-labelledby={`${id}-label ${id}`} onClick={() => setOpen((current) => !current)}>
        <span>{formatTime12(value)}</span>
        <Clock3 size={16} strokeWidth={1.8} aria-hidden="true" />
      </button>
      {hint ? <span className={styles.timePickerHint}>{hint}</span> : null}
      {open ? (
        <div className={styles.timePickerPanel} id={panelId}>
          <div className={styles.timePickerRow} role="group" aria-label={`${label} 오전·오후`}>
            {[false, true].map((isPm) => (
              <button key={String(isPm)} type="button" className={styles.timePickerCell} aria-pressed={pm === isPm} onClick={() => set(isPm, h12, minute)}>
                {isPm ? '오후' : '오전'}
              </button>
            ))}
          </div>
          <div className={styles.timePickerGrid} role="group" aria-label={`${label} 시`}>
            {HOURS_12.map((item) => (
              <button key={item} type="button" className={styles.timePickerCell} aria-pressed={valid && h12 === item} onClick={() => set(pm, item, minute)}>
                {item}시
              </button>
            ))}
          </div>
          <div className={styles.timePickerGrid} role="group" aria-label={`${label} 분`}>
            {MINUTES.map((item) => (
              <button key={item} type="button" className={styles.timePickerCell} aria-pressed={valid && minute === item} onClick={() => set(pm, h12, item)}>
                {pad(item)}분
              </button>
            ))}
          </div>
          <button
            type="button"
            className={styles.timePickerDone}
            onClick={() => {
              setOpen(false);
              onDone?.();
            }}
          >
            적용
          </button>
        </div>
      ) : null}
    </div>
  );
}
