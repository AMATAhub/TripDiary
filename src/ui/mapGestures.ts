/**
 * 벡터 지도(WorldMap·RouteMap) 공통 조작: 지도 칸 안에서만 마우스 휠·두 손가락 모아쥐기로 확대·축소, 끌어서 이동.
 * - 휠: 커서 위치를 기준으로 확대. 지도 칸 밖에서는 아무것도 하지 않아서 페이지가 평소처럼 스크롤돼요.
 * - 터치: 한 손가락은 페이지 스크롤(지도는 안 움직임, 안내 문구만), 두 손가락은 지도 이동·확대(가운데 점 기준).
 * - 마우스·펜: 끌면 이동.
 * - 갱신은 requestAnimationFrame 한 번에 모아서 적용해요 (느린 기기에서도 부드럽게).
 * - 휠·touchmove 리스너는 passive:false로 달아서 "[Intervention] Unable to preventDefault" 경고가 없어요.
 */
import { type RefObject, useEffect, useRef, useState } from 'react';

export interface MapView {
  k: number;
  x: number;
  y: number;
}

export const MAP_HINT_TEXT = '두 손가락으로 지도를 움직여요';
const HINT_MS = 1800;
const TOUCH_SLOP = 6;

/** (ax, ay)에 있는 지도 점이 화면에서 제자리에 있도록 factor배 확대·축소해요. k는 minK..maxK로 제한. */
export function zoomAt(view: MapView, factor: number, ax: number, ay: number, minK: number, maxK: number): MapView {
  const k = Math.min(maxK, Math.max(minK, view.k * factor));
  const ratio = k / view.k;
  return { k, x: ax - (ax - view.x) * ratio, y: ay - (ay - view.y) * ratio };
}

/** 휠 한 번의 확대 배율: 위로 굴리면(deltaY<0) 확대. 트랙패드 모아쥐기(ctrlKey)는 더 민감하게. */
export function wheelFactor(event: { deltaY: number; deltaMode: number; ctrlKey: boolean }): number {
  const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1;
  const delta = Math.max(-300, Math.min(300, event.deltaY * unit));
  return Math.exp(-delta * (event.ctrlKey ? 0.01 : 0.002));
}

interface GestureOptions {
  minK: number;
  maxK: number;
  /** 화면 좌표(client px) → 지도 좌표. 지도가 아직 없으면 null */
  toView: (clientX: number, clientY: number) => { x: number; y: number } | null;
  /** 지도 상태를 바꿔요 (한 프레임에 한 번 호출돼요) */
  update: (change: (view: MapView) => MapView) => void;
}

interface Tracked {
  x: number;
  y: number;
  type: string;
}

/** ref의 요소 안에서 휠·모아쥐기·끌기 조작을 켜요. 반환값 hint = "두 손가락으로" 안내를 보일지. */
export function useMapGestures(ref: RefObject<HTMLElement | null>, options: GestureOptions): { hint: boolean } {
  const optionsRef = useRef(options);
  useEffect(() => {
    optionsRef.current = options;
  });
  const [hint, setHint] = useState(false);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const pointers = new Map<number, Tracked>();
    let pinch: { mx: number; my: number; dist: number } | null = null;
    let touchStart: { x: number; y: number } | null = null;
    let usedTwoFingers = false;
    let pending: ((view: MapView) => MapView) | null = null;
    let frame = 0;
    let hintTimer = 0;

    const queue = (change: (view: MapView) => MapView) => {
      const before = pending;
      pending = before ? (view) => change(before(view)) : change;
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const run = pending;
        pending = null;
        if (run) optionsRef.current.update(run);
      });
    };
    const showHint = () => {
      setHint(true);
      window.clearTimeout(hintTimer);
      hintTimer = window.setTimeout(() => setHint(false), HINT_MS);
    };
    const touches = () => [...pointers.values()].filter((item) => item.type === 'touch');
    const measure = () => {
      const [a, b] = touches();
      if (!a || !b) return null;
      return { mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) };
    };

    const onWheel = (event: WheelEvent) => {
      const { toView, minK, maxK } = optionsRef.current;
      const at = toView(event.clientX, event.clientY);
      if (!at) return;
      event.preventDefault();
      const factor = wheelFactor(event);
      queue((view) => zoomAt(view, factor, at.x, at.y, minK, maxK));
    };

    const onPointerDown = (event: PointerEvent) => {
      if ((event.target as Element | null)?.closest('button')) return;
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY, type: event.pointerType });
      if (event.pointerType === 'touch') {
        if (touches().length === 1) {
          touchStart = { x: event.clientX, y: event.clientY };
          usedTwoFingers = false;
        }
        pinch = measure();
        if (pinch) usedTwoFingers = true;
      }
    };

    const onPointerMove = (event: PointerEvent) => {
      const tracked = pointers.get(event.pointerId);
      if (!tracked) return;
      const previous = { x: tracked.x, y: tracked.y };
      tracked.x = event.clientX;
      tracked.y = event.clientY;
      const { toView, minK, maxK } = optionsRef.current;
      if (tracked.type === 'touch') {
        const now = measure();
        if (now && pinch) {
          const before = toView(pinch.mx, pinch.my);
          const after = toView(now.mx, now.my);
          const factor = now.dist / pinch.dist;
          pinch = now;
          if (!before || !after) return;
          queue((view) => {
            const zoomed = zoomAt(view, factor, before.x, before.y, minK, maxK);
            return { ...zoomed, x: zoomed.x + (after.x - before.x), y: zoomed.y + (after.y - before.y) };
          });
        } else if (!usedTwoFingers && touchStart && Math.hypot(event.clientX - touchStart.x, event.clientY - touchStart.y) > TOUCH_SLOP) {
          showHint(); // 한 손가락 끌기: 지도는 그대로, 페이지가 스크롤돼요
        }
        return;
      }
      const from = toView(previous.x, previous.y);
      const to = toView(event.clientX, event.clientY);
      if (!from || !to) return;
      queue((view) => ({ ...view, x: view.x + (to.x - from.x), y: view.y + (to.y - from.y) }));
    };

    const onPointerEnd = (event: PointerEvent) => {
      const tracked = pointers.get(event.pointerId);
      if (!tracked) return;
      pointers.delete(event.pointerId);
      if (tracked.type !== 'touch') return;
      pinch = touches().length >= 2 ? measure() : null;
      // 한 손가락 끌기를 브라우저가 스크롤로 가져가면 pointercancel이 와요 → 안내
      if (event.type === 'pointercancel' && !usedTwoFingers && touches().length === 0) showHint();
    };

    // 두 손가락일 때만 브라우저 스크롤·확대를 막아요 (취소할 수 있는 touchmove에서만, 경고 없이)
    const onTouchMove = (event: TouchEvent) => {
      if (event.touches.length >= 2 && event.cancelable) event.preventDefault();
    };

    element.addEventListener('wheel', onWheel, { passive: false });
    element.addEventListener('touchmove', onTouchMove, { passive: false });
    element.addEventListener('pointerdown', onPointerDown);
    element.addEventListener('pointermove', onPointerMove);
    element.addEventListener('pointerup', onPointerEnd);
    element.addEventListener('pointercancel', onPointerEnd);
    element.addEventListener('pointerleave', onPointerEnd);
    return () => {
      element.removeEventListener('wheel', onWheel);
      element.removeEventListener('touchmove', onTouchMove);
      element.removeEventListener('pointerdown', onPointerDown);
      element.removeEventListener('pointermove', onPointerMove);
      element.removeEventListener('pointerup', onPointerEnd);
      element.removeEventListener('pointercancel', onPointerEnd);
      element.removeEventListener('pointerleave', onPointerEnd);
      cancelAnimationFrame(frame);
      window.clearTimeout(hintTimer);
    };
  }, [ref]);

  return { hint };
}

/** 화면 좌표를 svg 좌표로 (svg의 viewBox·preserveAspectRatio가 반영돼요) */
export function svgToView(svg: SVGSVGElement | null, clientX: number, clientY: number): { x: number; y: number } | null {
  const matrix = svg?.getScreenCTM();
  if (!svg || !matrix) return null;
  const point = new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse());
  return { x: point.x, y: point.y };
}
