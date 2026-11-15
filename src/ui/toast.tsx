import { type ReactNode, createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import { cx } from './primitives';
import styles from './ui.module.css';

export interface ToastOptions {
  message: string;
  tone?: 'info' | 'error';
  /** 되돌리기 같은 행동 버튼 */
  actionLabel?: string;
  onAction?: () => void;
  durationMs?: number;
  /** 같은 key의 알림은 새것으로 바꿔요 (연달아 쌓이지 않게) */
  key?: string;
}

interface ToastEntry extends ToastOptions {
  id: number;
}

interface ToastApi {
  show: (options: ToastOptions) => void;
  /** 삭제 뒤 되돌리기 토스트 */
  undo: (message: string, onUndo: () => void) => void;
  error: (message: string) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastEntry[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => {
    setToasts((list) => list.filter((toast) => toast.id !== id));
  }, []);

  const show = useCallback(
    (options: ToastOptions) => {
      const id = nextId.current++;
      setToasts((list) => [...(options.key ? list.filter((toast) => toast.key !== options.key) : list).slice(-2), { ...options, id }]);
      setTimeout(() => dismiss(id), options.durationMs ?? (options.onAction ? 6000 : 3500));
    },
    [dismiss],
  );

  // 화면(경로)을 옮기면 오류가 아닌 토스트는 걷어요. 되돌리기는 옮기기 전 화면 기준이라 새 화면의 내용을 가리지 않게 해요.
  // 쿼리만 바뀔 때(탭 전환)는 그대로 둬요. ToastProvider는 라우터 안에 있어요(App.tsx).
  const { pathname } = useLocation();
  const [shownPath, setShownPath] = useState(pathname);
  if (shownPath !== pathname) {
    setShownPath(pathname);
    setToasts((list) => (list.some((toast) => toast.tone !== 'error') ? list.filter((toast) => toast.tone === 'error') : list));
  }

  const api = useMemo<ToastApi>(
    () => ({
      show,
      undo: (message, onUndo) => show({ message, actionLabel: '되돌리기', onAction: onUndo }),
      error: (message) => show({ message, tone: 'error', durationMs: 6000 }),
    }),
    [show],
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className={styles.toasts} role="status" aria-live="polite">
        {toasts.map((toast) => (
          <div key={toast.id} className={cx(styles.toast, toast.tone === 'error' && styles.toastError)}>
            <span>{toast.message}</span>
            {toast.actionLabel && toast.onAction ? (
              <button
                type="button"
                className={styles.toastAction}
                onClick={() => {
                  toast.onAction?.();
                  dismiss(toast.id);
                }}
              >
                {toast.actionLabel}
              </button>
            ) : null}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const api = useContext(ToastContext);
  if (!api) throw new Error('ToastProvider가 필요해요');
  return api;
}
