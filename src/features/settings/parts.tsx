import type { ReactNode } from "react";
import { Chip, cx } from "@/ui";
import type { PermissionState } from "@/domain/types";
import styles from "./settings.module.css";

/** 켜기/끄기 스위치 (44px 터치 영역) */
export function Switch({
  checked,
  onChange,
  label,
  disabled,
  controls,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  disabled?: boolean;
  /** 켜면 나타나는 영역의 id (aria-controls + aria-expanded) */ controls?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      aria-controls={controls}
      aria-expanded={controls ? checked : undefined}
      className={styles.switch}
      disabled={disabled}
      onClick={() => onChange(!checked)}
    />
  );
}

/** 하나만 고르는 선택지 */
export function Segmented<T extends string>({
  items,
  value,
  onChange,
  label,
}: {
  items: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <div className={styles.segmented} role="radiogroup" aria-label={label}>
      {items.map((item) => (
        <button
          key={item.value}
          type="button"
          role="radio"
          aria-checked={item.value === value}
          className={styles.segment}
          onClick={() => onChange(item.value)}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}

export function Row({
  title,
  desc,
  children,
  top,
  wrap,
}: {
  title: string;
  desc?: ReactNode;
  children?: ReactNode;
  top?: boolean;
  wrap?: boolean;
}) {
  return (
    <div
      className={cx(styles.row, top && styles.rowTop, wrap && styles.rowWrap)}
    >
      <div className={styles.rowText}>
        <p className={styles.rowTitle}>{title}</p>
        {desc ? <p className={styles.desc}>{desc}</p> : null}
      </div>
      {children}
    </div>
  );
}

export const PERMISSION_LABEL: Record<PermissionState, string> = {
  granted: "허용됨",
  denied: "거절됨",
  unknown: "아직 묻지 않음",
  unsupported: "이 기기에서 지원 안 함",
};

/** 상태는 글자로도 말해요 (색만으로 구분하지 않아요) */
export function StateChip({ state }: { state: PermissionState }) {
  const variant =
    state === "granted" ? "pink" : state === "denied" ? "warn" : "light";
  return <Chip variant={variant}>{PERMISSION_LABEL[state]}</Chip>;
}

export function Panel({ children }: { children: ReactNode }) {
  return <div className={styles.panel}>{children}</div>;
}
