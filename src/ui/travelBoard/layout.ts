/**
 * 그림 여행 지도(TravelBoardMap)의 자리 잡기 — 순수 함수, React 없음.
 *
 * 실제 지도가 아니라 보드게임 길이에요: 머문 곳(사진)을 시간순으로 줄마다 놓고(넓으면 3~4개, 좁으면 2개),
 * 줄마다 방향을 바꿔 구불구불 이어요(지그재그). 날이 바뀌면 새 줄에서 시작하고, 그 모퉁이 위에 "n일 차" 도장을 찍어요.
 * 모든 "손맛"(사진 기울기·테이프·길의 흔들림·낙서 자리)은 여행·머문 곳 id에서 나온 씨앗으로 정해서 다시 그려도 같아요.
 * 낙서는 사진·번호·길·스티커·도장과 겹치지 않는 자리에만 놓아요.
 */
import type { MoveMode } from '@/domain/photoFlow';

/** 이동 스티커: 이동 수단 추정 + night(밤을 지나 다음 날로) */
export type BoardMode = MoveMode | 'night';

export interface BoardLayoutStop {
  id: string;
  /** 날 열쇠 (날짜). 바뀌면 새 줄에서 시작해요 */
  day: string;
}

export interface BoardLayoutLeg {
  mode?: BoardMode;
}

export interface BoardLayoutInput {
  /** 잰 너비(px). 높이는 이 너비에서 계산해요(잰 높이를 다시 쓰지 않아요) */
  width: number;
  stops: readonly BoardLayoutStop[];
  /** i번째 → i+1번째 이동 (길이 n-1) */
  legs: readonly (BoardLayoutLeg | undefined)[];
  seed: string;
}

export interface Pt {
  x: number;
  y: number;
}
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** 3차 베지어 한 토막 */
export interface Seg {
  p0: Pt;
  p1: Pt;
  p2: Pt;
  p3: Pt;
}

export interface BoardFrame {
  id: string;
  index: number;
  row: number;
  col: number;
  /** 기울이기 전 폴라로이드 왼쪽 위 */
  left: number;
  top: number;
  w: number;
  h: number;
  cx: number;
  cy: number;
  /** 도 (±4) */
  rotate: number;
  tape: { angle: number; tone: number; shift: number };
  /** 몇 번째 날(0부터) */
  dayIndex: number;
  /** 기울인 폴라로이드를 감싸는 상자 */
  bounds: Rect;
  /** 왼쪽 위 번호 표식 상자 */
  badge: Rect;
}

export interface BoardSticker {
  x: number;
  y: number;
  mode: BoardMode;
  tilt: number;
}

export interface BoardConnector {
  key: string;
  /** 출발 깃발은 -1, 도착 표식은 n */
  from: number;
  to: number;
  kind: 'start' | 'row' | 'turn' | 'end';
  mode?: BoardMode;
  segs: Seg[];
  d: string;
  /** 길 색 (날마다 바뀌어요, 0~3) */
  tone: number;
  sticker?: BoardSticker;
}

export interface BoardStamp {
  dayIndex: number;
  stopIndex: number;
  /** 가운데 */
  x: number;
  y: number;
  w: number;
  h: number;
  rotate: number;
}

export type DoodleKind = 'hills' | 'waves' | 'tree' | 'mountain' | 'cloud' | 'star' | 'sparkle' | 'compass' | 'camera' | 'food' | 'bird' | 'heart' | 'sun';

export interface BoardDoodle {
  key: string;
  kind: DoodleKind;
  x: number;
  y: number;
  size: number;
  rotate: number;
}

export interface BoardMarker {
  /** 깃발 기둥 아래 / 핀 끝 */
  x: number;
  y: number;
  box: Rect;
}

export interface BoardLayout {
  width: number;
  height: number;
  cols: number;
  frameW: number;
  frameH: number;
  photo: number;
  frames: BoardFrame[];
  connectors: BoardConnector[];
  stamps: BoardStamp[];
  start: BoardMarker | null;
  end: BoardMarker | null;
  doodles: BoardDoodle[];
}

// ───────── 치수 ─────────
/** 폴라로이드 테두리(위·옆) */
export const FRAME_PAD = 7;
/** 폴라로이드 아래 글 칸 (이름 두 줄 + 시각) */
export const FRAME_STRIP = 54;
/** 이동 스티커 지름 */
export const STICKER = 28;
/** 도장 크기 */
export const STAMP_W = 78;
export const STAMP_H = 40;
/** 맨 위 띠(출발 깃발·1일 차 도장) */
export const TOP_BAND = 92;
/** 줄 사이(도장·비행 호) */
export const ROW_GAP = 80;
/** 비행 호 꼭대기가 줄 위로 솟는 높이 */
const FLIGHT_RISE = 26;
/** 맨 아래 여백 */
const BOTTOM_PAD = 22;
/** 번호 표식이 폴라로이드 왼쪽 위로 나온 정도 */
export const BADGE_OUT = 9;
const BADGE_SIZE = 25;
const MAX_TILT = 4;
const JITTER_X = 4;
const JITTER_Y = 4;
const DOODLE_GAP = 5;

/** 한 칸의 가장 좁은 너비: 폴라로이드가 너무 작아지지 않게 */
const MIN_COL_W = 170;
const padFor = (width: number) => (width <= 360 ? 18 : width <= 480 ? 22 : 34);

/** 너비 → 한 줄 칸 수: 휴대폰(≤480px) 2개, 넓을수록 3~4개 */
export function boardCols(width: number): number {
  if (width <= 480) return 2;
  return Math.max(2, Math.min(4, Math.floor((width - padFor(width) * 2) / MIN_COL_W)));
}

// ───────── 씨앗 ─────────
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}
/** 같은 열쇠면 늘 같은 0~1 값 */
export function seeded(...parts: (string | number)[]): number {
  let t = hash(parts.join('|')) + 0x6d2b79f5;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
/** -1 ~ 1 */
const signed = (...parts: (string | number)[]) => seeded(...parts) * 2 - 1;

// ───────── 기하 ─────────
export function bezierAt(seg: Seg, t: number): Pt {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const d = t * t * t;
  return { x: a * seg.p0.x + b * seg.p1.x + c * seg.p2.x + d * seg.p3.x, y: a * seg.p0.y + b * seg.p1.y + c * seg.p2.y + d * seg.p3.y };
}

export function rectsOverlap(a: Rect, b: Rect, gap = 0): boolean {
  return a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;
}

const inflate = (r: Rect, by: number): Rect => ({ x: r.x - by, y: r.y - by, w: r.w + by * 2, h: r.h + by * 2 });
const around = (x: number, y: number, w: number, h = w): Rect => ({ x: x - w / 2, y: y - h / 2, w, h });
const f1 = (n: number) => (Math.round(n * 10) / 10).toString();

/** 기울인 상자의 바깥 상자 */
function rotatedBox(cx: number, cy: number, w: number, h: number, deg: number): Rect {
  const r = (Math.abs(deg) * Math.PI) / 180;
  const bw = w * Math.cos(r) + h * Math.sin(r);
  const bh = w * Math.sin(r) + h * Math.cos(r);
  return around(cx, cy, bw, bh);
}

function pathD(segs: readonly Seg[]): string {
  if (segs.length === 0) return '';
  const first = segs[0] as Seg;
  return `M${f1(first.p0.x)} ${f1(first.p0.y)}${segs.map((s) => ` C${f1(s.p1.x)} ${f1(s.p1.y)} ${f1(s.p2.x)} ${f1(s.p2.y)} ${f1(s.p3.x)} ${f1(s.p3.y)}`).join('')}`;
}

/** 길을 따라 고르게 찍은 점 (낙서가 길을 덮지 않게 확인할 때) */
export function samplePath(segs: readonly Seg[], perSeg = 24): Pt[] {
  const points: Pt[] = [];
  for (const seg of segs) for (let i = 0; i <= perSeg; i += 1) points.push(bezierAt(seg, i / perSeg));
  return points;
}

// ───────── 자리 잡기 ─────────
export function layoutBoard({ width, stops, legs, seed }: BoardLayoutInput): BoardLayout {
  const W = Math.max(240, Math.round(width));
  const cols = boardCols(W);
  const padX = padFor(W);
  const colW = (W - padX * 2) / cols;
  // 폴라로이드 사이에는 스티커(28) + 기울기·흔들림 여유가 들어가요
  const frameW = Math.max(80, Math.min(156, Math.floor((colW - (cols === 2 ? 48 : 52)) / 4) * 4));
  const photo = frameW - FRAME_PAD * 2;
  const frameH = FRAME_PAD + photo + FRAME_STRIP;
  const rowH = frameH + ROW_GAP;
  const cellX = (col: number) => padX + colW * (col + 0.5);
  const rowTop = (row: number) => TOP_BAND + row * rowH;
  const rowCy = (row: number) => rowTop(row) + frameH / 2;
  const n = stops.length;
  const empty: BoardLayout = { width: W, height: 0, cols, frameW, frameH, photo, frames: [], connectors: [], stamps: [], start: null, end: null, doodles: [] };
  if (n === 0) return empty;

  // 칸 번호: 날이 바뀌면 다음 줄 처음으로
  const slots: number[] = [];
  const dayIndexes: number[] = [];
  let slot = 0;
  let dayIndex = 0;
  stops.forEach((stop, index) => {
    if (index > 0 && stop.day !== stops[index - 1]?.day) {
      dayIndex += 1;
      if (slot % cols !== 0) slot = Math.ceil(slot / cols) * cols;
    }
    slots.push(slot);
    dayIndexes.push(dayIndex);
    slot += 1;
  });
  const colOf = (s: number) => {
    const row = Math.floor(s / cols);
    const k = s % cols;
    return row % 2 === 0 ? k : cols - 1 - k;
  };
  /** 줄 방향: 짝수 줄은 왼쪽→오른쪽 */
  const dirOf = (row: number) => (row % 2 === 0 ? 1 : -1);

  const frames: BoardFrame[] = stops.map((stop, index) => {
    const s = slots[index] as number;
    const row = Math.floor(s / cols);
    const col = colOf(s);
    // 양 끝 칸은 안쪽으로만 흔들어요(모퉁이 길·스티커 자리를 남겨요)
    let dx = signed(seed, stop.id, 'dx') * JITTER_X;
    if (col === cols - 1) dx = -Math.abs(dx);
    if (col === 0) dx = Math.abs(dx);
    const dy = signed(seed, stop.id, 'dy') * JITTER_Y;
    const tilt = signed(seed, stop.id, 'tilt');
    const rotate = Math.round((Math.sign(tilt || 1) * (1.2 + Math.abs(tilt) * (MAX_TILT - 1.2))) * 10) / 10;
    const cx = cellX(col) + dx;
    const cy = rowCy(row) + dy;
    const bounds = rotatedBox(cx, cy, frameW, frameH, rotate);
    // 번호 표식: 기울인 폴라로이드의 왼쪽 위 귀퉁이에서 BADGE_OUT 나와요(지름 25 + 테두리)
    const rad = (rotate * Math.PI) / 180;
    const bx = -frameW / 2 - BADGE_OUT + BADGE_SIZE / 2;
    const by = -frameH / 2 - BADGE_OUT + BADGE_SIZE / 2;
    const badge = around(cx + bx * Math.cos(rad) - by * Math.sin(rad), cy + bx * Math.sin(rad) + by * Math.cos(rad), BADGE_SIZE + 4);
    return {
      id: stop.id,
      index,
      row,
      col,
      left: cx - frameW / 2,
      top: cy - frameH / 2,
      w: frameW,
      h: frameH,
      cx,
      cy,
      rotate,
      tape: { angle: Math.round(signed(seed, stop.id, 'tape') * 9), tone: Math.floor(seeded(seed, stop.id, 'tone') * 4), shift: Math.round(signed(seed, stop.id, 'shift') * frameW * 0.14) },
      dayIndex: dayIndexes[index] as number,
      bounds,
      badge,
    };
  });

  const last = frames[n - 1] as BoardFrame;
  const lastSlot = slots[n - 1] as number;
  const endInRow = lastSlot % cols !== cols - 1;
  const rows = Math.floor(lastSlot / cols) + 1;
  let height = rowTop(rows) - ROW_GAP + BOTTOM_PAD;

  // 줄 안 이음: 가운데에서 가운데로(사진 칸이 덮는 부분은 안 보여요), 살짝 물결
  const rowSeg = (a: Pt, b: Pt, key: string, apex?: Pt): Seg => {
    const dx = b.x - a.x;
    if (apex) {
      // 비행: 줄 사이로 솟는 긴 호. 꼭대기(t=0.5)가 apex에 오게 조절점을 정해요
      const y = (apex.y - (a.y + b.y) / 8) / 0.75;
      const shift = (apex.x - (a.x + b.x) / 2) / 0.75;
      return { p0: a, p1: { x: a.x + dx * 0.22 + shift, y }, p2: { x: b.x - dx * 0.22 + shift, y }, p3: b };
    }
    const wave = (seeded(seed, key, 'wave') > 0.5 ? 1 : -1) * (8 + seeded(seed, key, 'amp') * 8);
    return { p0: a, p1: { x: a.x + dx * 0.42, y: a.y - wave }, p2: { x: b.x - dx * 0.42, y: b.y + wave }, p3: b };
  };
  /** 비행 호 꼭대기: 줄 위 띠, 왼쪽 사진 칸 오른쪽 끝과 오른쪽 사진의 번호 표식 사이 가운데 */
  const flightApex = (a: BoardFrame, b: BoardFrame | null, toX: number): Pt => {
    const y = rowTop(a.row) - FLIGHT_RISE;
    if (!b) return { x: (a.cx + toX) / 2, y };
    const [left, right] = a.cx < b.cx ? [a, b] : [b, a];
    return { x: (left.bounds.x + left.bounds.w + Math.min(right.bounds.x, right.badge.x)) / 2, y };
  };
  const r = STICKER / 2;

  const connectors: BoardConnector[] = [];
  for (let i = 0; i < n - 1; i += 1) {
    const a = frames[i] as BoardFrame;
    const b = frames[i + 1] as BoardFrame;
    const leg = legs[i];
    const mode = leg?.mode;
    const flight = mode === 'flight';
    const key = `${a.id}>${b.id}`;
    const tone = a.dayIndex % 4;
    if (a.row === b.row) {
      const seg = rowSeg({ x: a.cx, y: a.cy }, { x: b.cx, y: b.cy }, key, flight ? flightApex(a, b, b.cx) : undefined);
      const mid = bezierAt(seg, 0.5);
      connectors.push({ key, from: i, to: i + 1, kind: 'row', mode, segs: [seg], d: pathD([seg]), tone, ...(mode ? { sticker: { x: mid.x, y: mid.y, mode, tilt: Math.round(signed(seed, key, 'tilt') * 10) } } : {}) });
      continue;
    }
    // 모퉁이: 줄 끝(옆 여백)으로 돌아 다음 줄로. 날이 바뀌어 줄 중간에서 끝났으면 빈 칸을 지나 줄 끝까지 가요
    const dir = dirOf(a.row);
    const endCol = dir > 0 ? cols - 1 : 0;
    const segs: Seg[] = [];
    let from: Pt = { x: a.cx, y: a.cy };
    let sticker: Pt | null = null;
    if (a.col !== endCol) {
      const waypoint = { x: cellX(endCol), y: a.cy + signed(seed, key, 'wy') * 4 };
      const seg = rowSeg(from, waypoint, `${key}:run`, flight ? flightApex(a, null, waypoint.x) : undefined);
      segs.push(seg);
      sticker = bezierAt(seg, 0.5);
      from = waypoint;
    }
    // 바깥 여백으로 볼록: 가운데(t=0.5)가 두 사진 칸 바깥 + 스티커 반지름 + 여유에 오게
    const outer = dir > 0 ? Math.max(a.col === endCol ? a.bounds.x + a.bounds.w : -Infinity, b.bounds.x + b.bounds.w) : Math.min(a.col === endCol ? a.bounds.x : Infinity, b.bounds.x);
    const target = Math.min(W - r - 3, Math.max(r + 3, outer + dir * (r + 3)));
    const ctrlX = (8 * target - from.x - b.cx) / 6;
    const turn: Seg = { p0: from, p1: { x: ctrlX, y: from.y }, p2: { x: ctrlX, y: b.cy }, p3: { x: b.cx, y: b.cy } };
    segs.push(turn);
    if (!sticker) sticker = bezierAt(turn, 0.5);
    connectors.push({ key, from: i, to: i + 1, kind: 'turn', mode, segs, d: pathD(segs), tone, ...(mode ? { sticker: { x: sticker.x, y: sticker.y, mode, tilt: Math.round(signed(seed, key, 'tilt') * 10) } } : {}) });
  }

  // 출발 깃발: 맨 위 띠 왼쪽, 첫 사진 왼쪽으로 들어가요
  const first = frames[0] as BoardFrame;
  const startPt = { x: Math.max(14, Math.min(padX, first.bounds.x - 18)), y: TOP_BAND - 14 };
  // 상자는 깃발 천("출발") 자리(기둥 아래는 가는 선이라 사진 칸 옆 여백에 들어가요)
  const start: BoardMarker = { ...startPt, box: { x: startPt.x - 6, y: startPt.y - 50, w: 54, h: 32 } };
  const startSeg: Seg = { p0: startPt, p1: { x: startPt.x, y: first.cy - 10 }, p2: { x: first.cx - frameW * 0.9, y: first.cy }, p3: { x: first.cx, y: first.cy } };
  connectors.unshift({ key: 'start', from: -1, to: 0, kind: 'start', segs: [startSeg], d: pathD([startSeg]), tone: 0 });

  // 도착: 줄에 빈 칸이 있으면 다음 칸, 없으면 아래로
  const lastDir = dirOf(last.row);
  let endPt: Pt;
  let endSeg: Seg;
  if (endInRow) {
    const col = colOf(lastSlot + 1);
    endPt = { x: cellX(col), y: last.cy + 22 };
    endSeg = rowSeg({ x: last.cx, y: last.cy }, endPt, `${last.id}:end`);
  } else {
    endPt = { x: last.cx - lastDir * Math.min(frameW * 0.55, colW * 0.4), y: last.top + frameH + 78 };
    endSeg = { p0: { x: last.cx, y: last.cy }, p1: { x: last.cx, y: last.cy + frameH * 0.7 }, p2: { x: endPt.x + lastDir * 30, y: endPt.y - 6 }, p3: endPt };
    height = Math.max(height, endPt.y + 16 + BOTTOM_PAD);
  }
  const end: BoardMarker = { ...endPt, box: { x: endPt.x - 15, y: endPt.y - 40, w: 66, h: 44 } };
  connectors.push({ key: 'end', from: n - 1, to: n, kind: 'end', segs: [endSeg], d: pathD([endSeg]), tone: last.dayIndex % 4 });

  // 날 도장: 그날 첫 사진 위(줄 사이 띠)
  const stamps: BoardStamp[] = [];
  frames.forEach((frame, index) => {
    if (index > 0 && frame.dayIndex === frames[index - 1]?.dayIndex) return;
    // 줄 사이 띠의 위쪽: 번호 표식 위, 앞 줄 사진 아래. 사진 칸 너비 안이라 모퉁이 길·비행 스티커(칸 사이)와 비켜요
    const bandMid = frame.row === 0 ? 30 : rowTop(frame.row) - ROW_GAP * 0.575;
    // 첫 줄은 출발 깃발 오른쪽으로
    const offset = frame.row === 0 ? Math.max(STAMP_W / 2 + 4 - (frame.cx - (start.box.x + start.box.w)), 6) : 0;
    const x = Math.max(STAMP_W / 2 + 4, Math.min(W - STAMP_W / 2 - 4, frame.cx + offset));
    stamps.push({ dayIndex: frame.dayIndex, stopIndex: index, x, y: bandMid + signed(seed, frame.id, 'sy') * 2, w: STAMP_W, h: STAMP_H, rotate: Math.round((seeded(seed, frame.id, 'srot') > 0.5 ? 1 : -1) * (4 + seeded(seed, frame.id, 'sr') * 4)) });
  });

  // 낙서가 덮으면 안 되는 자리: 사진·번호·도장·깃발·핀·스티커·길
  const occupied: Rect[] = [
    ...frames.flatMap((frame) => [inflate(frame.bounds, 4), inflate(frame.badge, 2)]),
    ...stamps.map((stamp) => inflate(rotatedBox(stamp.x, stamp.y, stamp.w, stamp.h, stamp.rotate), 3)),
    inflate(start.box, 2),
    inflate(end.box, 2),
    ...connectors.flatMap((connector) => (connector.sticker ? [around(connector.sticker.x, connector.sticker.y, STICKER + 4)] : [])),
  ];
  const pathBoxes = connectors.flatMap((connector) => samplePath(connector.segs, 20).map((point) => around(point.x, point.y, 10)));
  const blocked = [...occupied, ...pathBoxes];
  const doodles: BoardDoodle[] = [];
  const tryDoodle = (key: string, kinds: readonly DoodleKind[], x: number, y: number, sizes: readonly number[]) => {
    const kind = kinds[Math.floor(seeded(seed, key, 'kind') * kinds.length)] as DoodleKind;
    for (const size of sizes) {
      const box = around(x, y, size);
      if (box.x < 4 || box.y < 4 || box.x + box.w > W - 4 || box.y + box.h > height - 4) continue;
      if (blocked.some((rect) => rectsOverlap(rect, box, DOODLE_GAP))) continue;
      blocked.push(box);
      doodles.push({ key, kind, x, y, size, rotate: Math.round(signed(seed, key, 'rot') * 8) });
      return true;
    }
    return false;
  };
  // 맨 위 오른쪽: 나침반
  tryDoodle('compass', ['compass'], W - padX - 14, TOP_BAND / 2 + 2, [48, 40, 32]);
  // 빈 칸 (날이 일찍 끝난 줄, 도착 칸 빼고)
  const filled = new Set(slots);
  if (endInRow) filled.add(lastSlot + 1);
  for (let s = 0; s < rows * cols; s += 1) {
    if (filled.has(s)) continue;
    const row = Math.floor(s / cols);
    const big = Math.min(frameW * 0.8, 96);
    tryDoodle(`cell${s}`, ['hills', 'waves', 'tree', 'mountain', 'camera', 'food'], cellX(colOf(s)), rowCy(row) + 4, [big, big * 0.8, big * 0.6]);
  }
  // 줄 사이 작은 낙서 (조용히: 반쯤만)
  for (let row = 1; row < rows; row += 1) {
    for (let c = 0; c <= cols; c += 1) {
      const key = `gap${row}:${c}`;
      if (seeded(seed, key, 'on') < 0.5) continue;
      const x = c === 0 ? padX * 0.6 : c === cols ? W - padX * 0.6 : padX + colW * c;
      tryDoodle(key, ['star', 'sparkle', 'cloud', 'bird', 'heart', 'sun'], x, rowTop(row) - ROW_GAP / 2, [30, 24, 18]);
    }
  }
  // 맨 아래 띠
  if (!endInRow) tryDoodle('foot', ['waves', 'hills', 'cloud'], last.cx + lastDir * colW * 0.6, height - 44, [44, 34]);

  return { width: W, height: Math.ceil(height), cols, frameW, frameH, photo, frames, connectors, stamps, start, end, doodles };
}
