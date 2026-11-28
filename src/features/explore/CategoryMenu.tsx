import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { cx, Icon } from '@/ui';
import styles from './explore.module.css';

/** 여행지 카드의 태그와 같은 이름이에요. 자주 찾는 분위기부터 보여 줘요. */
export const CATEGORIES = ['휴양', '자연', '액티비티', '미식', '쇼핑', '산책', '문화', '축제', '전시', '사찰'] as const;

/** 여행지 자료의 추천 일수(3~7일) */
export const DAY_OPTIONS = [3, 4, 5, 6, 7] as const;

const ITEM = '[role="menuitemcheckbox"], [role="menuitem"]:not(:disabled)';

interface FilterOption<T> {
  value: T;
  label: string;
}

/**
 * 탐색 탭 옆 "이름 ▾" 메뉴: 여러 개를 골라 여행지를 거를 수 있어요(하나라도 맞으면 보여요).
 * 키보드: 버튼에서 Enter·Space·↓로 열고, ↑↓·Home·End로 옮기고, Space·Enter로 켜고 끄고, Esc로 닫아요. 바깥을 누르거나 Tab이면 닫혀요.
 */
export function FilterMenu<T extends string | number>({ name, options, selected, onChange }: { name: string; options: readonly FilterOption<T>[]; selected: readonly T[]; onChange: (next: T[]) => void }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const chosen = new Set<T>(selected);

  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) buttonRef.current?.focus();
  };

  useEffect(() => {
    if (!open) return undefined;
    wrapRef.current?.querySelector<HTMLElement>(ITEM)?.focus();
    const onPointer = (event: PointerEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointer);
    return () => document.removeEventListener('pointerdown', onPointer);
  }, [open]);

  // 고른 순서와 상관없이 메뉴 순서대로 담아요.
  const toggle = (value: T) => {
    onChange(options.map((option) => option.value).filter((item) => (item === value ? !chosen.has(item) : chosen.has(item))));
  };

  const onMenuKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const list = [...(wrapRef.current?.querySelectorAll<HTMLElement>(ITEM) ?? [])];
    const index = list.indexOf(document.activeElement as HTMLElement);
    const move = (to: number) => {
      event.preventDefault();
      list[(to + list.length) % list.length]?.focus();
    };
    if (event.key === 'ArrowDown') move(index + 1);
    else if (event.key === 'ArrowUp') move(index - 1);
    else if (event.key === 'Home') move(0);
    else if (event.key === 'End') move(list.length - 1);
    else if (event.key === 'Escape') {
      event.preventDefault();
      close(true);
    } else if (event.key === 'Tab') setOpen(false);
  };

  const labels = options.filter((option) => chosen.has(option.value)).map((option) => option.label);
  const summary = labels.length === 0 ? '' : labels.length === 1 ? labels[0] : `${labels[0]} 외 ${labels.length - 1}`;

  return (
    <div className={styles.categoryWrap} ref={wrapRef}>
      <button
        ref={buttonRef}
        type="button"
        className={cx(styles.categoryButton, labels.length > 0 && styles.categoryButtonOn)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={labels.length > 0 ? `${name}: ${labels.join(', ')} 선택됨` : name}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' && !open) {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        {name}
        {summary ? <span className={styles.categorySummary}>{summary}</span> : null}
        <Icon icon={ChevronDown} size={16} className={cx(styles.categoryChevron, open && styles.categoryChevronOpen)} />
      </button>
      {open ? (
        <div className={styles.categoryMenu} role="menu" id={menuId} aria-label={`여행지 ${name}`} onKeyDown={onMenuKey}>
          {options.map((option) => {
            const on = chosen.has(option.value);
            return (
              <button key={option.value} type="button" role="menuitemcheckbox" aria-checked={on} tabIndex={-1} className={cx(styles.categoryItem, on && styles.categoryItemOn)} onClick={() => toggle(option.value)}>
                <span className={styles.categoryCheck} aria-hidden="true">
                  {on ? <Icon icon={Check} size={14} /> : null}
                </span>
                {option.label}
              </button>
            );
          })}
          <button type="button" role="menuitem" tabIndex={-1} className={styles.categoryClear} disabled={labels.length === 0} onClick={() => onChange([])}>
            선택 지우기
          </button>
        </div>
      ) : null}
    </div>
  );
}

const CATEGORY_OPTIONS = CATEGORIES.map((value) => ({ value: value as string, label: value }));
const DAY_MENU_OPTIONS = DAY_OPTIONS.map((value) => ({ value: value as number, label: `${value}일` }));

export function CategoryMenu({ selected, onChange }: { selected: readonly string[]; onChange: (next: string[]) => void }) {
  return <FilterMenu name="카테고리" options={CATEGORY_OPTIONS} selected={selected} onChange={onChange} />;
}

export function DaysMenu({ selected, onChange }: { selected: readonly number[]; onChange: (next: number[]) => void }) {
  return <FilterMenu name="추천일 수" options={DAY_MENU_OPTIONS} selected={selected} onChange={onChange} />;
}
