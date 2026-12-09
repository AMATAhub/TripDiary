import { type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode, type RefObject, memo, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { cx } from './primitives';
import { DayStamp, Doodle, EndPin, HouseSticker, StartFlag, Sticker } from './travelBoard/art';
import { type BoardMode, STICKER, layoutBoard } from './travelBoard/layout';
import styles from './TravelBoardMap.module.css';

export type { BoardMode } from './travelBoard/layout';

export interface BoardStop {
  id: string;
  /** 장소 이름 ("이름 없는 곳"도) */
  name: string;
  /** 보이는 시각 "09:10–09:40", "21:40 – 다음 날 00:30" */
  time: string;
  /** 화면 읽기에서 시각 앞에 붙는 날짜 (여행 전체를 보일 때, 예: "11월 20일 (금)") */
  date?: string;
  photoCount: number;
  lodging?: boolean;
  /** 날 열쇠(날짜): 바뀌면 새 줄에서 도장과 함께 시작해요 */
  day: string;
  /** 도장 글 ("1일 차") */
  dayLabel: string;
  /** 도장 아래 작은 글 ("11월 20일") */
  daySub?: string;
}

export interface BoardMove {
  mode: BoardMode;
  /** 화면 읽기 글 (예: "약 1.8 km · 2시간 · 걸어서(추정)") */
  text: string;
}

interface Props {
  /** 시간순 머문 곳 */
  stops: readonly BoardStop[];
  /** i번째 → i+1번째 이동 (없으면 스티커 없이 점선만) */
  moves?: readonly (BoardMove | undefined)[];
  /** 사진: index번째 사진(0은 대표 사진). stackPhotos가 아니면 늘 0이에요 */
  renderPhoto: (stop: BoardStop, index: number) => ReactNode;
  /**
   * 머문 곳의 사진을 모두 겹겹이 쌓아 보여요(비스듬한 폴라로이드 더미). 사진을 옆으로 끌면 다음·이전 사진으로 넘어가요.
   * 키보드는 Page Down·Page Up으로 넘겨요.
   */
  stackPhotos?: boolean;
  selectedId?: string | null;
  onSelect?: (id: string) => void;
  /** 사진을 누르면 팝업이 열리면 그 안내(예: "방문 기록 열기"). 버튼 이름 끝에 붙이고 aria-haspopup을 달아요 */
  selectHint?: string;
  /** 지도 이름 (예: "여행 전체 흐름 지도") */
  label: string;
  /** 손맛(기울기·테이프·낙서)을 정하는 씨앗: 여행 id 등. 같은 값이면 늘 같은 모양 */
  seed?: string;
  className?: string;
}

const DEFAULT_WIDTH = 360;

/** 화면 읽기 이름: "1. 기요미즈데라, 09:10–09:40, 사진 2장" */
export function boardStopLabel(stop: BoardStop, index: number): string {
  return `${index + 1}. ${stop.name}${stop.lodging ? ' · 숙소(추정)' : ''}, ${stop.date ? `${stop.date} ` : ''}${stop.time}, 사진 ${stop.photoCount}장`;
}

/** 칸 너비만 재요(높이는 자리 잡기에서 나와요 → 잰 높이가 다시 그림을 바꾸는 고리가 없어요) */
function useWidth(ref: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const history: number[] = [];
    const read = () => {
      const w = Math.round(element.clientWidth);
      if (w <= 0) return;
      // 스크롤 막대가 생겼다 사라지며 두 너비를 오가면(A→B→A) 처음 것을 지켜요
      if (history.length >= 2 && history[history.length - 2] === w && Math.abs((history[history.length - 1] ?? w) - w) < 32) return;
      history.push(w);
      if (history.length > 4) history.shift();
      setWidth((current) => (current === w ? current : w));
    };
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(read);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}

/**
 * 그림 여행 지도: 실제 지도가 아니라 손그림 종이 지도 + 스티커 다이어리예요.
 * 머문 곳의 대표 사진을 폴라로이드로 시간순 보드게임 길 위에 놓고, 알록달록 점선으로 이어요(날마다 새 줄 + 도장).
 * 이동은 길 가운데 스티커(걸어서·대중교통·차·비행·밤), 처음은 출발 깃발, 끝은 도착 핀.
 * 사진은 시간순 번호 목록(<ol>)이라 화면 읽기·키보드(화살표·Home·End)로 차례대로 닿아요. 꾸밈은 모두 숨겨요.
 */
/** 더미 뒤 카드의 기울기·밀림 (앞에서부터) */
const STACK = [
  { rot: 9, x: 10, y: -4 },
  { rot: -8, x: -9, y: 5 },
] as const;
/** 이만큼 옆으로 끌면 넘겨요 (px) */
const FLIP_PX = 40;
/** 이만큼 옆으로 움직여야 끌기로 봐요 (그 전에는 누르기·세로 스크롤) */
const DRAG_START_PX = 10;

export const TravelBoardMap = memo(function TravelBoardMap({ stops, moves, renderPhoto, stackPhotos = false, selectedId, onSelect, selectHint, label, seed = '', className }: Props) {
  const hintId = useId();
  const noteId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const measured = useWidth(wrapRef);
  const width = measured || DEFAULT_WIDTH;

  const stopsKey = stops.map((stop) => `${stop.id}@${stop.day}`).join('|');
  const legsKey = (moves ?? []).map((move) => move?.mode ?? '').join('|');
  // eslint-disable-next-line react-hooks/exhaustive-deps -- 열쇠(stopsKey·legsKey)가 자리에 쓰는 값을 대표해요(부르는 곳이 배열을 매번 새로 만들어요)
  const layout = useMemo(() => layoutBoard({ width, stops, legs: moves ?? [], seed }), [width, stopsKey, legsKey, seed]);

  const selectedIndex = stops.findIndex((stop) => stop.id === selectedId);
  const [focusIndex, setFocusIndex] = useState(-1);
  // 목록에 탭으로 들어오면 마지막으로 머문 사진(없으면 고른 사진, 없으면 첫 사진)으로
  const active = focusIndex >= 0 && focusIndex < stops.length ? focusIndex : Math.max(0, selectedIndex);

  // 사진 더미: 머문 곳마다 지금 맨 위 사진 번호, 끄는 중인 카드
  const [shown, setShown] = useState<Record<string, number>>({});
  const [dragging, setDragging] = useState<{ id: string; dx: number } | null>(null);
  const drag = useRef<{ id: string; x: number; y: number; dx: number; moved: boolean } | null>(null);
  /** 끌어서 넘긴 직후의 click은 누르기로 치지 않아요 */
  const swallowClick = useRef(false);
  const [announce, setAnnounce] = useState('');
  const countOf = (stop: BoardStop) => (stackPhotos ? Math.max(1, stop.photoCount) : 1);
  const flip = (stop: BoardStop, step: 1 | -1) => {
    const count = countOf(stop);
    if (count < 2) return;
    const next = ((shown[stop.id] ?? 0) + step + count) % count;
    setShown((current) => ({ ...current, [stop.id]: next }));
    setAnnounce(`${stop.name} 사진 ${next + 1}/${count}`);
  };
  const onPointerDown = (stop: BoardStop) => (event: PointerEvent<HTMLButtonElement>) => {
    if (countOf(stop) < 2 || (event.pointerType === 'mouse' && event.button !== 0)) return;
    drag.current = { id: stop.id, x: event.clientX, y: event.clientY, dx: 0, moved: false };
  };
  const onPointerMove = (stop: BoardStop) => (event: PointerEvent<HTMLButtonElement>) => {
    const current = drag.current;
    if (!current || current.id !== stop.id) return;
    const dx = event.clientX - current.x;
    const dy = event.clientY - current.y;
    if (!current.moved) {
      if (Math.abs(dy) > DRAG_START_PX && Math.abs(dy) >= Math.abs(dx)) {
        drag.current = null; // 세로로 움직이면 페이지 스크롤이에요
        return;
      }
      if (Math.abs(dx) < DRAG_START_PX) return;
      current.moved = true;
      event.currentTarget.setPointerCapture?.(event.pointerId);
    }
    current.dx = dx;
    setDragging({ id: stop.id, dx });
  };
  const onPointerEnd = (stop: BoardStop) => () => {
    const current = drag.current;
    drag.current = null;
    if (!current || current.id !== stop.id || !current.moved) return;
    swallowClick.current = true;
    // 끈 뒤 브라우저가 click을 안 보내는 경우도 있어요: 다음 누르기를 삼키지 않게 곧 풀어요
    window.setTimeout(() => {
      swallowClick.current = false;
    }, 0);
    setDragging(null);
    if (Math.abs(current.dx) >= FLIP_PX) flip(stop, current.dx < 0 ? 1 : -1);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLOListElement>) => {
    const buttons = [...(listRef.current?.querySelectorAll<HTMLButtonElement>('[data-flow-stop]') ?? [])];
    const at = buttons.indexOf(event.target as HTMLButtonElement);
    if (at < 0) return;
    let next: number;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = Math.min(buttons.length - 1, at + 1);
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = Math.max(0, at - 1);
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = buttons.length - 1;
    else if (stackPhotos && (event.key === 'PageDown' || event.key === 'PageUp')) {
      const stop = stops[at];
      if (stop && countOf(stop) > 1) {
        event.preventDefault();
        flip(stop, event.key === 'PageDown' ? 1 : -1);
      }
      return;
    } else return;
    event.preventDefault();
    buttons[next]?.focus();
  };

  if (stops.length === 0) {
    return (
      <div className={cx(styles.board, className)} ref={wrapRef} role="group" aria-label={label}>
        <div className={cx(styles.paper, styles.emptyPaper)}>
          <p className={styles.empty}>위치가 있는 사진이 없어 지도에 놓을 곳이 없어요</p>
        </div>
      </div>
    );
  }

  return (
    <div className={cx(styles.board, className)} ref={wrapRef} role="group" aria-label={label} aria-describedby={`${hintId} ${noteId}`}>
      <span className="sr-only" id={hintId}>
        화살표 키로 앞뒤 머문 곳으로 옮겨 가요. 사진을 누르면 아래 기록에서 그곳을 보여 줘요.
        {stackPhotos ? ' 사진이 여러 장인 곳은 Page Down·Page Up 키나 옆으로 끌어서 사진을 넘겨요.' : ''}
      </span>
      {stackPhotos ? (
        <span className="sr-only" aria-live="polite">
          {announce}
        </span>
      ) : null}
      <div className={cx(styles.paper, layout.frameW < 100 && styles.compact)} style={{ height: layout.height }}>
        <svg className={styles.art} width={layout.width} height={layout.height} viewBox={`0 0 ${layout.width} ${layout.height}`} aria-hidden="true" focusable="false">
          <g>
            {layout.doodles.map((doodle) => (
              <Doodle key={doodle.key} kind={doodle.kind} x={doodle.x} y={doodle.y} size={doodle.size} rotate={doodle.rotate} />
            ))}
          </g>
          <g>
            {layout.connectors.map((connector) => (
              <g key={connector.key} className={styles[`path${connector.tone}`]}>
                <path d={connector.d} className={styles.pathWash} />
                <path d={connector.d} className={connector.mode === 'flight' ? styles.pathFlight : styles.pathDots} />
              </g>
            ))}
          </g>
          {layout.start ? (
            <g transform={`translate(${layout.start.x.toFixed(1)} ${layout.start.y.toFixed(1)})`}>
              <StartFlag />
            </g>
          ) : null}
          {layout.end ? (
            <g transform={`translate(${layout.end.x.toFixed(1)} ${layout.end.y.toFixed(1)})`}>
              <EndPin />
            </g>
          ) : null}
          {layout.stamps.map((stamp) => {
            const stop = stops[stamp.stopIndex];
            return stop ? (
              <g key={`stamp-${stamp.stopIndex}`} transform={`translate(${stamp.x.toFixed(1)} ${stamp.y.toFixed(1)}) rotate(${stamp.rotate})`}>
                <DayStamp w={stamp.w} h={stamp.h} title={stop.dayLabel} sub={stop.daySub} />
              </g>
            ) : null;
          })}
          {layout.connectors.map((connector) =>
            connector.sticker ? (
              <g key={`sticker-${connector.key}`} transform={`translate(${connector.sticker.x.toFixed(1)} ${connector.sticker.y.toFixed(1)})`}>
                <Sticker mode={connector.sticker.mode} size={STICKER} tilt={connector.sticker.tilt} />
              </g>
            ) : null,
          )}
        </svg>
        <ol className={styles.stops} aria-label="머문 곳 순서" ref={listRef} onKeyDown={onKeyDown}>
          {layout.frames.map((frame) => {
            const stop = stops[frame.index] as BoardStop;
            const selected = stop.id === selectedId;
            const move = moves?.[frame.index];
            const count = countOf(stop);
            const top = Math.min(shown[stop.id] ?? 0, count - 1);
            const dx = dragging?.id === stop.id ? dragging.dx : 0;
            return (
              <li key={stop.id} className={styles.stopItem} style={{ left: frame.left, top: frame.top, width: frame.w, height: frame.h }}>
                {/* 사진이 여러 장이면 뒤에 비스듬한 폴라로이드를 겹겹이(다음 사진들) 깔아요 */}
                {STACK.slice(0, Math.max(0, count - 1)).map((card, depth) => (
                  <span
                    key={depth}
                    className={styles.stackCard}
                    style={{ '--rot': `${frame.rotate + card.rot}deg`, '--sx': `${card.x}px`, '--sy': `${card.y}px`, '--photo': `${layout.photo}px`, zIndex: -1 - depth } as CSSProperties}
                    aria-hidden="true"
                  >
                    <span className={styles.photo}>{renderPhoto(stop, (top + depth + 1) % count)}</span>
                  </span>
                ))}
                {/* 폴라로이드(그림) 위에 같은 크기의 투명 버튼: 버튼 이름은 시간순 읽기 글, 보이는 이름표는 꾸밈으로 숨겨요 */}
                <div
                  className={cx(styles.frame, selected && styles.frameSelected, dx !== 0 && styles.frameDragging)}
                  style={{ '--rot': `${frame.rotate}deg`, '--photo': `${layout.photo}px`, '--drag': `${dx}px`, '--drag-rot': `${(dx / 12).toFixed(1)}deg` } as CSSProperties}
                >
                  <span className={cx(styles.tape, styles[`tape${frame.tape.tone}`])} style={{ '--tape-rot': `${frame.tape.angle}deg`, '--tape-shift': `${frame.tape.shift}px` } as CSSProperties} aria-hidden="true" />
                  <span className={styles.photo} aria-hidden="true">
                    {renderPhoto(stop, top)}
                  </span>
                  {count > 1 ? (
                    <span className={styles.stackCount} aria-hidden="true">
                      {top + 1}/{count}
                    </span>
                  ) : null}
                  <span className={cx(styles.caption, stop.time.length > 11 && styles.captionLongTime)} aria-hidden="true">
                    <span className={styles.name}>{stop.name}</span>
                    <span className={styles.time}>{stop.time}</span>
                  </span>
                  <span className={cx(styles.num, styles[`num${frame.dayIndex % 4}`])} aria-hidden="true">
                    {frame.index + 1}
                  </span>
                  {stop.lodging ? <HouseSticker /> : null}
                  <button
                    type="button"
                    data-flow-stop=""
                    className={cx(styles.hit, count > 1 && styles.hitSwipe)}
                    aria-label={selectHint ? `${boardStopLabel(stop, frame.index)}, ${selectHint}` : boardStopLabel(stop, frame.index)}
                    aria-haspopup={selectHint ? 'dialog' : undefined}
                    aria-current={selected ? 'true' : undefined}
                    tabIndex={frame.index === active ? 0 : -1}
                    onFocus={() => setFocusIndex(frame.index)}
                    onClick={() => {
                      if (swallowClick.current) {
                        swallowClick.current = false;
                        return;
                      }
                      onSelect?.(stop.id);
                    }}
                    onPointerDown={onPointerDown(stop)}
                    onPointerMove={onPointerMove(stop)}
                    onPointerUp={onPointerEnd(stop)}
                    onPointerCancel={onPointerEnd(stop)}
                  />
                </div>
                {move && frame.index < stops.length - 1 ? <span className="sr-only">{move.mode === 'night' ? move.text : `다음 곳까지 ${move.text}`}</span> : null}
              </li>
            );
          })}
        </ol>
      </div>
      <p className={styles.note} id={noteId}>
        실제 거리·방향이 아니라 시간 순서대로 그린 그림 지도예요
      </p>
    </div>
  );
});
