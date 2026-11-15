import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { Check, Moon, Sun, SunMoon } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { usePreferences, useStore } from "@/data/hooks";
import { Icon, IconButton, useToast } from "@/ui";
import {
  THEME_OPTIONS,
  type ThemeChoice,
  themeButtonLabel,
  themeChangedMessage,
} from "./theme";
import styles from "./ThemeMenu.module.css";

const ICONS: Record<ThemeChoice, LucideIcon> = {
  light: Sun,
  dark: Moon,
  system: SunMoon,
};

function systemPrefersDark(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-color-scheme: dark)").matches
  );
}

/**
 * 상단 바의 화면 테마 버튼. 누르면 라이트 · 다크 · 기기 설정 따르기 중에서 고르는 작은 메뉴가 열려요.
 * 프로필의 "화면 테마"와 같은 값(preferences.theme)을 바꿔서 두 곳이 늘 같아요.
 * 키보드: 버튼에서 Enter·Space·↓로 열고, ↑↓·Home·End로 옮기고, Enter로 고르고, Esc로 닫아요(포커스는 버튼으로).
 */
export function ThemeMenu() {
  const theme = usePreferences().theme;
  const store = useStore();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  const trigger = () =>
    wrapRef.current?.querySelector<HTMLButtonElement>(
      "button[aria-haspopup]",
    ) ?? null;
  const items = () => [
    ...(wrapRef.current?.querySelectorAll<HTMLButtonElement>(
      '[role="menuitemradio"]',
    ) ?? []),
  ];

  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) trigger()?.focus();
  };

  // 메뉴가 열리면 지금 고른 항목으로 포커스. 바깥을 누르면 닫아요.
  useEffect(() => {
    if (!open) return;
    const list = [
      ...(wrapRef.current?.querySelectorAll<HTMLButtonElement>(
        '[role="menuitemradio"]',
      ) ?? []),
    ];
    (
      list.find((item) => item.getAttribute("aria-checked") === "true") ??
      list[0]
    )?.focus();
    const onPointer = (event: PointerEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    return () => document.removeEventListener("pointerdown", onPointer);
  }, [open]);

  const choose = (next: ThemeChoice) => {
    close(true);
    if (next === store.getState().preferences.theme) return;
    store.updatePreferences((p) => ({ ...p, theme: next }));
    toast.show({
      message: themeChangedMessage(next, systemPrefersDark()),
      durationMs: 3000,
    });
  };

  const onMenuKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const list = items();
    const index = list.indexOf(document.activeElement as HTMLButtonElement);
    const move = (to: number) => {
      event.preventDefault();
      list[(to + list.length) % list.length]?.focus();
    };
    if (event.key === "ArrowDown") move(index + 1);
    else if (event.key === "ArrowUp") move(index - 1);
    else if (event.key === "Home") move(0);
    else if (event.key === "End") move(list.length - 1);
    else if (event.key === "Escape") {
      event.preventDefault();
      close(true);
    } else if (event.key === "Tab") setOpen(false);
  };

  return (
    <div className={styles.wrap} ref={wrapRef}>
      <IconButton
        icon={ICONS[theme]}
        label={themeButtonLabel(theme)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" && !open) {
            event.preventDefault();
            setOpen(true);
          }
        }}
      />
      {open ? (
        <div
          className={styles.menu}
          role="menu"
          id={menuId}
          aria-label="화면 테마"
          onKeyDown={onMenuKey}
        >
          {THEME_OPTIONS.map((option) => {
            const checked = option.value === theme;
            return (
              <button
                key={option.value}
                type="button"
                role="menuitemradio"
                aria-checked={checked}
                tabIndex={-1}
                className={styles.item}
                onClick={() => choose(option.value)}
              >
                <Icon icon={ICONS[option.value]} size={18} />
                <span className={styles.itemLabel}>{option.label}</span>
                {checked ? (
                  <Icon icon={Check} size={16} className={styles.check} />
                ) : null}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
