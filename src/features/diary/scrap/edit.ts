/**
 * 다이어리 꾸미기에서 조각을 옮기고 고치는 계산 (React 없는 순수 함수).
 * 스티커·테이프는 글을 가리지 않아요: 놓은 자리가 글이나 제목 위면 가장 가까운 빈 자리로 살짝 옮겨요.
 */
import type { DecorItem, Trip } from '@/domain/types';
import { eachDate } from '@/domain/date';
import { autoStickers, autoTapes, capItems, isEmptyPhoto, type Look, memoFit, type MemoText, PAGE_GAP, PAGE_H, PAGE_W, RIGHT_X, cardPhotos, stuckPhotos, tiltFor, type TypeScale } from './layout';
import { type MoodId, isWord, moodOf, shufflePool, stickerRatio, themeOf } from './materials';

/** 글 자리를 아는 데 필요한 것 */
export interface EditContext {
  memo: (date: string) => MemoText;
  scale: TypeScale;
}

const clampTo = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high);

/** 조각의 가운데가 종이 밖으로 나가지 않게 */
export function clampItem(item: DecorItem): DecorItem {
  const cx = item.x + item.w / 2;
  const cy = item.y + item.h / 2;
  return { ...item, x: Math.round(item.x + clampTo(cx, 16, PAGE_W - 16) - cx), y: Math.round(item.y + clampTo(cy, 14, PAGE_H - 14) - cy) };
}

/** 펼침면 좌표(왼쪽 장 0, 오른쪽 장 RIGHT_X부터)로 옮겨요. 가운데가 넘어간 쪽 장에 붙어요. single이면 그 장 안에서만 */
export function moveItem(item: DecorItem, spreadX: number, y: number, left: number, single: boolean): DecorItem {
  if (single) return { ...item, x: Math.round(spreadX), y: Math.round(y) };
  const right = spreadX + item.w / 2 > PAGE_W + PAGE_GAP / 2;
  return { ...item, p: left + (right ? 1 : 0), x: Math.round(spreadX - (right ? RIGHT_X : 0)), y: Math.round(y) };
}

export const spreadX = (item: DecorItem, left: number): number => item.x + (item.p > left ? RIGHT_X : 0);

/** 사진 아래 손글씨 한 줄의 높이(px) */
const CAPTION = 30;

interface Zone {
  l: number;
  r: number;
  t: number;
  b: number;
}

/** 이 장에서 글이 있는 자리: 제목, 메모지의 글, 사진 아래 한 줄 */
function textZones(look: Look, page: number, ctx: EditContext): Zone[] {
  const zones: Zone[] = page === 0 ? [{ l: 20, r: 286, t: 18, b: 90 }] : [];
  const stuck = stuckPhotos(look);
  for (const item of look.items) {
    if (item.p !== page) continue;
    if (item.k === 'photo' && !isEmptyPhoto(item)) zones.push({ l: item.x + 12, r: item.x + item.w - 12, t: item.y + item.h - (CAPTION * ctx.scale.text) / ctx.scale.k, b: item.y + item.h - 6 });
    if (item.k !== 'memo') continue;
    const memo = ctx.memo(item.ref);
    const { zone } = memoFit(item, memo, look, ctx.scale, cardPhotos(memo, stuck) !== null);
    zones.push({ l: item.x + zone.l, r: item.x + zone.r, t: item.y + zone.t, b: item.y + zone.b });
  }
  return zones;
}

export function avoidText(item: DecorItem, look: Look, ctx: EditContext): DecorItem {
  if (item.k !== 'sticker' && item.k !== 'tape') return item;
  const zones = textZones(look, item.p, ctx);
  let at = item;
  for (let round = 0; round < 6; round += 1) {
    const cx = at.x + at.w / 2;
    const cy = at.y + at.h / 2;
    const hw = at.w * 0.44;
    const hh = at.h * 0.44;
    const hit = zones.find((zone) => cx + hw > zone.l && cx - hw < zone.r && cy + hh > zone.t && cy - hh < zone.b);
    if (!hit) break;
    const moves = [
      [hit.l - (cx + hw), 0],
      [hit.r - (cx - hw), 0],
      [0, hit.t - (cy + hh)],
      [0, hit.b - (cy - hh)],
    ]
      .map(([dx, dy]) => ({ dx: dx as number, dy: dy as number, to: { ...at, x: Math.round(at.x + (dx as number)), y: Math.round(at.y + (dy as number)) } }))
      .filter(({ to }) => {
        const kept = clampItem(to);
        return Math.abs(kept.x - to.x) < 2 && Math.abs(kept.y - to.y) < 2;
      })
      .sort((a, b) => Math.hypot(a.dx, a.dy) - Math.hypot(b.dx, b.dy));
    // 옮긴 자리가 다른 글 위가 아닌 것부터
    const free = moves.find(({ to }) => !zones.some((zone) => zone !== hit && to.x + to.w / 2 + hw > zone.l && to.x + to.w / 2 - hw < zone.r && to.y + to.h / 2 + hh > zone.t && to.y + to.h / 2 - hh < zone.b));
    const next = free ?? moves[0];
    if (!next) break;
    at = next.to;
  }
  return at;
}

/** 놓았을 때: 종이 안으로, 글을 비켜서 */
export function settle(item: DecorItem, look: Look, ctx: EditContext): { item: DecorItem; moved: boolean } {
  const kept = clampItem(item);
  const at = avoidText(kept, look, ctx);
  return { item: at, moved: Math.hypot(at.x - kept.x, at.y - kept.y) > 3 };
}

/**
 * 방향키로 옮기기: 글 앞에서 막히면 글 건너편까지 가요 (비키는 규칙이 매번 제자리로 되밀지 않게).
 * 그 방향으로 더 갈 곳이 없으면 null
 */
export function stepItem(item: DecorItem, dx: number, dy: number, look: Look, ctx: EditContext, left: number, single: boolean): DecorItem | null {
  const from = { x: spreadX(item, left), y: item.y };
  const length = Math.hypot(dx, dy);
  for (let times = 1; times * length < PAGE_W * 2 + PAGE_GAP; times += 1) {
    const at = settle(moveItem(item, from.x + dx * times, from.y + dy * times, left, single), look, ctx).item;
    const gone = ((spreadX(at, left) - from.x) * dx + (at.y - from.y) * dy) / length;
    if (gone >= Math.min(3, length / 2)) return at;
  }
  return null;
}

/** 글이 길어져도 모든 스티커가 글을 비키게 (사진·메모지는 그대로) */
export function settleAll(look: Look, ctx: EditContext): Look {
  return { ...look, items: look.items.map((item) => avoidText(item, look, ctx)) };
}

const LIMIT: Record<string, { min: number; max: number }> = { sticker: { min: 30, max: 190 }, tape: { min: 44, max: 260 }, memo: { min: 130, max: 326 }, photo: { min: 70, max: 310 } };

/** 크기(배율)와 각도를 바꿔요. 가운데는 그대로 두고, 메모지는 글을 읽기 좋게 조금만 기울여요 */
export function resizeItem(item: DecorItem, factor: number, rotation: number): DecorItem {
  const limit = LIMIT[item.k] ?? { min: 30, max: 300 };
  const w = Math.round(clampTo(item.w * factor, limit.min, limit.max));
  const h = item.k === 'tape' ? item.h : item.k === 'sticker' ? Math.round(w * stickerRatio(item.ref)) : Math.round(clampTo((item.h * w) / item.w, 70, 480));
  const turned = Math.round(((((rotation + 180) % 360) + 360) % 360) - 180);
  const r = item.k === 'memo' ? clampTo(turned, -12, 12) : turned;
  return { ...item, w, h, r, x: Math.round(item.x + (item.w - w) / 2), y: Math.round(item.y + (item.h - h) / 2) };
}

/** 분위기 바꾸기: 사진·메모지·붙인 스티커는 그 자리에 두고 표지·속지·메모지 색·테이프만 갈아요 */
export function applyMood(look: Look, mood: MoodId, trip: Trip, ctx: EditContext): Look {
  const info = moodOf(mood);
  const days = eachDate(trip.startDate, trip.endDate);
  const kept = tiltFor(trip, look.items, look.mood, info.id)
    .filter((item) => item.k !== 'tape')
    .map((item) => (item.k === 'memo' ? { ...item, v: info.memos[Math.max(0, days.indexOf(item.ref)) % info.memos.length] } : item));
  const next: Look = { ...look, mood: info.id, cover: info.id, paper: info.paper, items: capItems([...kept, ...autoTapes(info.id, days.length)]) };
  return settleAll(next, ctx);
}

/** "알아서 꾸미기": 정해 둔 자리에 여행지·분위기 스티커를 새로 섞어 붙여요 (글자 스티커 자리는 그대로) */
export function shuffleStickers(look: Look, trip: Trip, ctx: EditContext, random: () => number): Look {
  const mood = moodOf(look.mood).id;
  const theme = themeOf(trip.destinations);
  const pool = shufflePool(mood, theme);
  for (let index = pool.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [pool[index], pool[other]] = [pool[other] as string, pool[index] as string];
  }
  let next = 0;
  const days = eachDate(trip.startDate, trip.endDate).length;
  const fresh = autoStickers(mood, theme, days).map((item) => {
    if (isWord(item.ref)) return item;
    const ref = pool[next % pool.length] as string;
    next += 1;
    return { ...item, ref, r: Math.round(random() * 24 - 12) };
  });
  return settleAll({ ...look, items: capItems([...look.items.filter((item) => item.k !== 'sticker' && item.k !== 'tape'), ...autoTapes(mood, days), ...fresh]) }, ctx);
}

/** 새 조각을 붙일 자리: 그 장에서 다른 조각과 가장 덜 겹치는 곳 */
const SPOTS: readonly (readonly [number, number])[] = [
  [288, 316], [60, 322], [176, 508], [292, 120], [60, 500], [290, 496], [175, 190], [60, 190], [290, 220], [175, 324],
];

export function placeNew(item: Omit<DecorItem, 'x' | 'y'>, look: Look, ctx: EditContext): DecorItem {
  const crowd = (at: DecorItem) =>
    look.items
      .filter((other) => other.p === at.p && other.k !== 'tape')
      .reduce((sum, other) => {
        const w = Math.min(at.x + at.w, other.x + other.w) - Math.max(at.x, other.x);
        const h = Math.min(at.y + at.h, other.y + other.h) - Math.max(at.y, other.y);
        return w > 0 && h > 0 ? sum + w * h * (other.k === 'sticker' ? 2 : 1) : sum;
      }, 0);
  return SPOTS.map(([x, y]) => settle({ ...item, x: Math.round(x - item.w / 2), y: Math.round(y - item.h / 2) }, look, ctx).item).sort((a, b) => crowd(a) - crowd(b))[0] as DecorItem;
}
