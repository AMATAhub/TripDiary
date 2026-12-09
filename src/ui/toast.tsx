import { type ReactNode, createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router';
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

/**
 * 열린 팝업(모달 dialog) 안의 알림 자리. 모달이 떠 있으면 바깥 문서는 inert라 그 밑의 알림은 보이지도 눌리지도 않아요.
 * 그래서 맨 위에 열린 팝업이 알림을 대신 그려요(되돌리기·오류를 팝업 안에서 바로 봐요). 팝업이 닫히면 원래 자리로 돌아가요.
 */
interface ToastOutletApi {
  top: string | null;
  /** 지금 떠 있는 알림 수 */
  count: number;
  register: (id: string) => () => void;
  region: ReactNode;
}
const ToastOutletContext = createContext<ToastOutletApi | null>(null);

/** Dialog가 열려 있는 동안 넣어요. 맨 위(마지막에 열린) 팝업 한 곳에서만 알림을 그려요. */
export function ToastOutlet() {
  const outlet = useContext(ToastOutletContext);
  const id = useId();
  const register = outlet?.register;
  useEffect(() => register?.(id), [register, id]);
  // 팝업 안에는 알림이 있을 때만 자리를 그려요(빈 status 칸을 팝업마다 두지 않게)
  return outlet && outlet.top === id && outlet.count > 0 ? outlet.region : null;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastEntry[]>([]);
  const nextId = useRef(1);
  // 열린 팝업들(열린 순서). 마지막이 맨 위예요.
  const [outlets, setOutlets] = useState<string[]>([]);
  const register = useCallback((id: string) => {
    setOutlets((list) => [...list.filter((item) => item !== id), id]);
    return () => setOutlets((list) => list.filter((item) => item !== id));
  }, []);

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

  const top = outlets.at(-1) ?? null;
  const region = useMemo(
    () => (
      <div className={styles.toasts} role="status" aria-live="polite">
        {toasts.map((toast) => (
          <div key={toast.id} className={toast.tone === 'error' ? `${styles.toast} ${styles.toastError}` : styles.toast}>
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
    ),
    [toasts, dismiss],
  );
  const outletApi = useMemo<ToastOutletApi>(() => ({ top, count: toasts.length, register, region }), [top, toasts.length, register, region]);

  return (
    <ToastContext.Provider value={api}>
      <ToastOutletContext.Provider value={outletApi}>{children}</ToastOutletContext.Provider>
      {top === null ? region : null}
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const api = useContext(ToastContext);
  if (!api) throw new Error('ToastProvider가 필요해요');
  return api;
}
