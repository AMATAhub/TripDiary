import { type RefObject, useEffect, useState } from 'react';

/**
 * 요소가 화면 가까이 오면 true (한 번 true가 되면 그대로).
 * 사진 수백 장이어도 관찰자는 rootMargin별로 하나만 써요.
 */
type Callback = (visible: boolean) => void;
const observers = new Map<string, { observer: IntersectionObserver; callbacks: Map<Element, Callback> }>();

function observe(element: Element, margin: string, callback: Callback): () => void {
  if (typeof IntersectionObserver === 'undefined') {
    callback(true);
    return () => undefined;
  }
  let entry = observers.get(margin);
  if (!entry) {
    const callbacks = new Map<Element, Callback>();
    const observer = new IntersectionObserver(
      (records) => {
        for (const record of records) {
          if (record.isIntersecting) callbacks.get(record.target)?.(true);
        }
      },
      { rootMargin: margin },
    );
    entry = { observer, callbacks };
    observers.set(margin, entry);
  }
  entry.callbacks.set(element, callback);
  entry.observer.observe(element);
  const current = entry;
  return () => {
    current.callbacks.delete(element);
    current.observer.unobserve(element);
  };
}

export function useVisible(ref: RefObject<Element | null>, margin = '400px'): boolean {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element || visible) return;
    return observe(element, margin, (next) => {
      if (next) setVisible(true);
    });
  }, [ref, margin, visible]);
  return visible;
}

/** 끝에 닿으면 onReach (무한 스크롤 감시용). 매번 다시 알려요. */
export function useSentinel(ref: RefObject<Element | null>, onReach: () => void, enabled: boolean): void {
  useEffect(() => {
    const element = ref.current;
    if (!element || !enabled || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver((records) => {
      if (records.some((record) => record.isIntersecting)) onReach();
    }, { rootMargin: '600px' });
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref, onReach, enabled]);
}
