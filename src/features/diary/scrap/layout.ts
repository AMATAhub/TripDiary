/**
 * 다이어리 한 권의 배치 (React 없는 순수 함수).
 * - 종이 한 장은 350 × 530 칸. 저장하는 위치·크기도 이 칸 수라서 화면 크기가 바뀌어도 그대로예요.
 * - 메모지 한 장이 하루예요: 그날 사진과 글, 다녀온 곳이 함께 있어요(cardShape).
 * - 꾸미지 않은 여행은 메모지와 테이프만 자동으로 배치하고(같은 여행은 늘 같은 모양), 꾸민 여행은 저장한 배치를 지금 기록에 맞춰요.
 */
import { type LocalDate, eachDate, formatMonthDay, parseDate, weekdayKo } from '@/domain/date';
import { placeById } from '@/domain/trip';
import { type DecorItem, type DiaryDecor, LIMITS, type PhotoMeta, type Trip } from '@/domain/types';
import { DEFAULT_MOOD, type MoodInfo, type StickerSlots, type StickerTheme, autoCover, moodOf, shufflePool, slotsFor, stickerRatio } from './materials';

export const PAGE_W = 350;
export const PAGE_H = 530;
/** 펼친 두 장 사이(고리 자리) */
export const PAGE_GAP = 44;
/** 펼침면에서 오른쪽 장이 시작하는 칸 */
export const RIGHT_X = PAGE_W + PAGE_GAP;

export type DecorKind = 'sticker' | 'tape' | 'memo' | 'photo';
/** 꾸미기에서 고치는 값 (저장 시각·자동 표시는 저장할 때 붙여요) */
export type Look = Pick<DiaryDecor, 'mood' | 'cover' | 'paper' | 'font' | 'size' | 'items'>;

/** 아직 사진이 없는 자리. 사진이 생기면 차례로 채워요 */
export const EMPTY_PHOTO = 'empty';
/** 여행 표지 그림 */
export const COVER_PHOTO = 'cover';
export const isEmptyPhoto = (item: DecorItem): boolean => item.k === 'photo' && item.ref.startsWith(EMPTY_PHOTO);

type Box = Pick<DecorItem, 'x' | 'y' | 'w' | 'h' | 'r'>;
const box = (x: number, y: number, w: number, h: number, r = 0): Box => ({ x, y, w, h, r });

/** 첫 장: 제목 아래를 첫날이 채워요 */
const FIRST_MEMO = box(24, 92, 302, 414);
/** 둘째 장부터: 한 장에 담는 날 수마다 빈자리 없이 채우는 자리 */
const MEMO_SPOTS: Readonly<Record<number, readonly Box[]>> = {
  1: [box(24, 24, 302, 482)],
  2: [box(24, 24, 302, 234, -1), box(24, 272, 302, 234, 1)],
  3: [box(24, 24, 302, 152, -1), box(24, 189, 302, 152), box(24, 354, 302, 152, 1)],
};
/** 하루짜리 여행의 둘째 장: 사진 수마다 한 장을 꽉 채우는 자리 */
const ALBUM_PHOTOS: Readonly<Record<number, readonly Box[]>> = {
  1: [box(34, 36, 282, 458, -2)],
  2: [box(24, 30, 302, 226, -2), box(24, 276, 302, 226, 2)],
  3: [box(24, 30, 302, 226, -2), box(24, 276, 144, 226, 2), box(182, 276, 144, 226, -2)],
};
const ALBUM_MAX = 3;
/** 메모지 한 장에 보여 주는 사진 수. 나머지는 +N으로 */
export const CARD_PHOTOS = 3;

function sticker(id: string, ref: string, p: number, x: number, y: number, w: number, r: number): DecorItem {
  return { id, k: 'sticker', ref, p, x, y, w, h: Math.round(w * stickerRatio(ref)), r };
}
function tape(id: string, ref: string, p: number, x: number, y: number, w: number, r: number, h = 24): DecorItem {
  return { id, k: 'tape', ref, p, x, y, w, h, r };
}

const evenUp = (count: number): number => count + (count % 2);

/** 장마다 며칠씩 담을지: 첫 장에 첫날, 그 뒤는 한 장에 사흘까지. 늘 두 장씩 펼쳐지게 짝수 장에 고르게 나눠요 */
export function daysPerPage(days: number): number[] {
  const rest = Math.max(0, days - 1);
  if (rest === 0) return [1];
  const pages = evenUp(1 + Math.ceil(rest / 3)) - 1;
  return [1, ...Array.from({ length: pages }, (_, index) => Math.floor(rest / pages) + (index < rest % pages ? 1 : 0))];
}

/** 메모지 자리들 (첫날부터 차례로) */
function memoSlots(days: number): { p: number; box: Box }[] {
  return daysPerPage(days).flatMap((count, p) => (p === 0 ? [{ p, box: FIRST_MEMO }] : (MEMO_SPOTS[count] ?? []).map((spot) => ({ p, box: spot }))));
}

/** 자동 배치에 쓰는 사진: 파일이 있는 것만 찍은 순서로, 고르게 띄워서 (고른 표지 사진이 있으면 맨 앞) */
export function pickPhotos(trip: Pick<Trip, 'id' | 'cover'>, photos: readonly PhotoMeta[], count: number): string[] {
  const own = photosOfTrip(trip.id, photos);
  if (own.length === 0 || count <= 0) return [];
  const chosen = trip.cover?.startsWith('photo:') ? trip.cover.slice('photo:'.length) : '';
  const lead = own.find((photo) => photo.id === chosen);
  const rest = own.filter((photo) => photo !== lead);
  const room = lead ? count - 1 : count;
  const spread = rest.length <= room ? rest : Array.from({ length: room }, (_, index) => rest[Math.floor((index * rest.length) / room)] as PhotoMeta);
  return [...(lead ? [lead] : []), ...spread].map((photo) => photo.id);
}

export function photosOfTrip(tripId: string, photos: readonly PhotoMeta[]): PhotoMeta[] {
  return photos
    .filter((photo) => photo.tripId === tripId && !photo.fileMissing)
    .sort((a, b) => (a.takenAt ?? a.date ?? '').localeCompare(b.takenAt ?? b.date ?? '') || a.id.localeCompare(b.id));
}

/** 내가 고른 표지. 복사해 온 일정의 표지 그림은 내 여행 사진으로 오해할 수 있어서 빼요 */
export const ownCover = (trip: Pick<Trip, 'cover' | 'origin'>): string | undefined => (trip.origin && trip.cover?.startsWith('asset:') ? undefined : trip.cover);
/** 사진 말고도 보여 줄 표지 그림이 있는지 (사용자가 고른 그림만, 자동으로 그린 그림은 빼요) */
const hasCoverPicture = (trip: Pick<Trip, 'cover' | 'origin'>): boolean => !!ownCover(trip)?.startsWith('asset:');

const FULL_DRESS_PAGES = 12;
/** 저장할 수 있는 마지막 장 번호 (decorItemSchema의 p) */
const LAST_PAGE = 80;

/** 한 권에 붙일 수 있는 수를 넘으면 스티커·테이프, 그다음 사진을 뒤에서부터 덜어요. 메모지는 늘 남겨요 */
export function capItems(items: readonly DecorItem[]): DecorItem[] {
  let over = items.length - LIMITS.maxDecorItems;
  if (over <= 0) return [...items];
  const drop = new Set<DecorItem>();
  for (const kinds of [['sticker', 'tape'], ['photo']]) {
    for (let index = items.length - 1; index >= 0 && over > 0; index -= 1) {
      const item = items[index] as DecorItem;
      if (!kinds.includes(item.k)) continue;
      drop.add(item);
      over -= 1;
    }
  }
  return items.filter((item) => !drop.has(item));
}

type Spot = readonly [x: number, y: number, w: number, r: number];
/** 테이프 자리: 사진 모서리와 메모지 위쪽 가장자리 (글은 비켜서) */
const TAPES_FIRST: readonly Spot[] = [[236, 80, 78, 5]];
const TAPES_ON: Readonly<Record<number, readonly Spot[]>> = { 0: [[132, 24, 86, -4]], 1: [[132, 12, 86, -4]], 2: [[40, 12, 74, -4], [232, 260, 70, 4]], 3: [[40, 12, 74, -4], [246, 343, 66, 4]] };

/** 스티커 자리: 사진 모서리와 가장자리 위주예요. 글 위면 보여 줄 때 비켜요 */
function stickersFirst(slots: StickerSlots): DecorItem[] {
  return [
    sticker('s-0-a', slots.a, 0, 284, 18, 58, 12),
    sticker('s-0-b', slots.b, 0, 14, 316, 44, 0),
    sticker('s-0-l', slots.l, 0, 30, 106, 108, -3),
    sticker('s-0-c', slots.c, 0, 266, 450, 62, 6),
    sticker('s-0-d', slots.d, 0, 34, 462, slots.d.startsWith('w-') ? 76 : 52, -6),
  ];
}
type SlotSpot = readonly [key: keyof StickerSlots, x: number, y: number, w: number, r: number];
const STICKERS_ON: Readonly<Record<number, readonly SlotSpot[]>> = {
  0: [['f', 236, 44, 84, 6], ['l', 214, 224, 112, -4], ['i', 20, 230, 86, -7], ['j', 236, 412, 84, 6]],
  1: [['f', 262, 14, 70, 6], ['g', 14, 316, 54, -8], ['h', 276, 306, 52, 8], ['j', 262, 446, 66, 5], ['k', 34, 36, 86, -5]],
  2: [['f', 270, 12, 62, 6], ['g', 14, 120, 52, -8], ['h', 278, 366, 52, 8], ['j', 268, 446, 60, 5], ['k', 30, 280, 86, -5]],
  3: [['f', 118, 10, 48, 8], ['g', 10, 134, 50, -8], ['h', 118, 298, 48, 10], ['j', 12, 464, 52, 5], ['k', 84, 484, 84, -5]],
};

function stickersOn(base: StickerSlots, p: number, count: number, pool: readonly string[]): DecorItem[] {
  // 둘째 장은 정해 둔 스티커, 그다음 장부터는 묶음에서 이어 골라 같은 스티커가 되풀이되지 않게 해요
  const next = (index: number) => pool[((p - 2) * 5 + index) % pool.length] as string;
  const slots = p < 2 ? base : { ...base, f: next(0), g: next(1), h: next(2), j: next(3), k: ['w-best', 'w-pic', 'w-yum'][p % 3] as string };
  // 아주 긴 여행은 뒤쪽 장을 가볍게 꾸며요(한 권에 붙일 수 있는 조각 수가 정해져 있어요)
  const spots = STICKERS_ON[count] ?? [];
  return (p >= FULL_DRESS_PAGES ? spots.slice(0, 1) : spots).map(([key, x, y, w, r]) => sticker(`s-${p}-${key}`, slots[key], p, x, y, w, r));
}

/** 장마다 메모지 수. 하루짜리 여행은 둘째 장이 사진 장(0)이에요 */
const pagePlan = (days: number): number[] => (days <= 1 ? [1, 0] : daysPerPage(days));

/** 자동 배치에 붙는 장식은 테이프뿐이에요. 스티커는 직접 붙이거나 "알아서 꾸미기"를 눌렀을 때만 붙어요(소유자 결정 2026-12-22) */
export function autoTapes(mood: string, days: number): DecorItem[] {
  const { tapes } = moodOf(mood);
  return pagePlan(days).flatMap((count, p) => (p === 0 ? TAPES_FIRST : (TAPES_ON[count] ?? [])).map(([x, y, w, r], index) => tape(`t-${p}-${'ab'[index]}`, tapes[(p === 0 ? 1 : index === 0 ? 2 : 0) % tapes.length] as string, p, x, y, w, r, 22)));
}

/** "알아서 꾸미기"가 붙이는 스티커 */
export function autoStickers(mood: string, theme: StickerTheme, days: number): DecorItem[] {
  const { id } = moodOf(mood);
  const slots = slotsFor(id, theme);
  const used = new Set(Object.values(slots));
  const all = shufflePool(id, theme);
  const pool = [...all.filter((ref) => !used.has(ref)), ...all.filter((ref) => used.has(ref))];
  return pagePlan(days).flatMap((count, p) => (p === 0 ? stickersFirst(slots) : stickersOn(slots, p, count, pool)));
}

/** 반듯한 분위기(유리)는 사진과 메모지를 기울이지 않아요 */
function levelled(info: MoodInfo, items: readonly DecorItem[]): DecorItem[] {
  return items.map((item) => (info.straight && (item.k === 'photo' || item.k === 'memo') && item.r !== 0 ? { ...item, r: 0 } : item));
}

/**
 * 분위기를 바꿀 때 사진과 메모지의 기울기: 자동 배치 그대로인 조각만 새 분위기를 따라요(유리는 반듯하게, 종이는 조금 기울게).
 * 직접 옮기거나 돌린 조각은 그대로 둬요.
 */
export function tiltFor(trip: Trip, items: readonly DecorItem[], from: string, to: string): DecorItem[] {
  const was = !!moodOf(from).straight;
  const next = !!moodOf(to).straight;
  if (was === next) return [...items];
  const auto = autoLook(trip, [], { mood: 'sea' }).items.filter((item) => item.k === 'photo' || item.k === 'memo');
  const slots = new Map<string, readonly (Box & { p: number })[]>(auto.map((item) => [item.id, [item]]));
  // 사진 장은 사진 수마다 자리가 달라요
  const album = auto.find((item) => item.id === 'p-2');
  if (album) for (let index = 0; index < ALBUM_MAX; index += 1) slots.set(`p-${index + 2}`, Object.values(ALBUM_PHOTOS).flatMap((spots) => spots.slice(index, index + 1).map((spot) => ({ ...spot, p: album.p }))));
  return items.map((item) => {
    const spots = item.k === 'photo' || item.k === 'memo' ? slots.get(item.id) : undefined;
    const slot = spots?.find((spot) => item.p === spot.p && item.x === spot.x && item.y === spot.y && item.w === spot.w && item.r === (was ? 0 : spot.r));
    return slot ? { ...item, r: next ? 0 : slot.r } : item;
  });
}

/** 꾸미지 않은 여행의 배치 */
export function autoLook(trip: Trip, photos: readonly PhotoMeta[], look: Partial<Look> = {}): Look {
  const info = moodOf(look.mood ?? DEFAULT_MOOD);
  const dates = eachDate(trip.startDate, trip.endDate);
  const items: DecorItem[] = levelled(info, [
    ...(dates.length === 1 ? albumItems(trip, photos) : []),
    ...memoSlots(dates.length).map(({ p, box: spot }, index) => memoItem(dates[index] as LocalDate, index, info.memos, p, spot)),
    ...autoTapes(info.id, dates.length),
  ]);
  return { mood: info.id, cover: look.cover ?? autoCover(trip, info.id), paper: look.paper ?? info.paper, font: look.font ?? 'clean', size: look.size ?? 0, items };
}

/** 하루짜리 여행의 둘째 장: 메모지에 다 못 담은 사진, 없으면 내가 고른 표지 그림이나 빈 사진 자리 */
function albumItems(trip: Trip, photos: readonly PhotoMeta[]): DecorItem[] {
  const more = photosOfTrip(trip.id, photos).slice(CARD_PHOTOS, CARD_PHOTOS + ALBUM_MAX).map((photo) => photo.id);
  const refs = more.length > 0 ? more : [hasCoverPicture(trip) ? COVER_PHOTO : EMPTY_PHOTO];
  return refs.map((ref, index) => ({ id: `p-${index + 2}`, k: 'photo', ref, p: 1, ...(ALBUM_PHOTOS[refs.length]?.[index] as Box) }));
}

function memoItem(date: LocalDate, index: number, memos: readonly string[], p: number, spot: Box): DecorItem {
  return { id: `m-${date}`, k: 'memo', ref: date, v: memos[index % memos.length], p, ...spot };
}

/**
 * 저장한 꾸미기를 지금 여행에 맞춰요.
 * - 여행 날짜에서 빠진 날의 메모지는 새로 생긴 날이 이어받고, 남으면 빼고, 모자라면 뒷장에 더해요
 * - 비어 있던 사진 자리는 아직 붙이지 않은 사진으로 채워요
 * - 이 기기에 없는 사진·모르는 재료는 지우지 않고 그대로 둬요(그리지만 않아요)
 */
export function resolveLook(trip: Trip, photos: readonly PhotoMeta[]): Look {
  const saved = trip.decor;
  if (!saved || saved.auto || saved.items.length === 0) return autoLook(trip, photos, saved ? { mood: saved.mood, cover: saved.cover, paper: saved.paper, font: saved.font, size: saved.size } : {});
  const info = moodOf(saved.mood);
  const dates = eachDate(trip.startDate, trip.endDate);
  const known = new Set<string>(dates);
  const have = new Set(saved.items.filter((item) => item.k === 'memo' && known.has(item.ref)).map((item) => item.ref));
  const missing = dates.filter((date) => !have.has(date));
  const seen = new Set<string>();
  // 여행을 다른 날로 옮겼으면 빠진 날의 메모지를 새 날이 차례로 이어받아요(꾸민 자리가 그대로 남게)
  const items = saved.items.flatMap((item): DecorItem[] => {
    if (item.k !== 'memo') return [item];
    const ref = known.has(item.ref) ? item.ref : missing.shift();
    if (!ref || seen.has(ref)) return [];
    seen.add(ref);
    return [ref === item.ref ? item : { ...item, id: `m-${ref}`, ref }];
  });
  if (missing.length > 0) {
    const from = 1 + Math.max(0, ...items.map((item) => item.p));
    missing.forEach((date, index) => {
      const p = Math.min(LAST_PAGE, from + Math.floor(index / 3));
      const onPage = Math.min(3, missing.length - Math.floor(index / 3) * 3);
      const spot = (MEMO_SPOTS[onPage] as readonly Box[])[index % 3] as Box;
      items.push({ ...memoItem(date, index, info.memos, p, spot), ...(info.straight ? { r: 0 } : {}) });
    });
  }
  const used = new Set(items.filter((item) => item.k === 'photo').map((item) => item.ref));
  const spare = photosOfTrip(trip.id, photos).filter((photo) => !used.has(photo.id));
  return { mood: saved.mood, cover: saved.cover, paper: saved.paper, font: saved.font, size: saved.size, items: capItems(items).map((item) => (isEmptyPhoto(item) && spare.length > 0 ? { ...item, ref: (spare.shift() as PhotoMeta).id } : item)) };
}

/** 몇 장짜리인지 (늘 짝수: 두 장씩 펼쳐요) */
export function pageCount(look: Pick<Look, 'items'>): number {
  return evenUp(Math.max(2, 1 + Math.max(0, ...look.items.map((item) => item.p))));
}

export interface MemoText {
  day: string;
  date: string;
  weekday: string;
  /** 화면 낭독기용 날짜 */
  fullDate: string;
  text: string;
  places: string;
  /** 그날 사진 (파일이 있는 것만 찍은 순서로) */
  photos: readonly string[];
}

/** 메모지에 적을 글: 그날 감상과 다녀온 곳(방문 기록·사진에 연결된 곳). 계획만 한 곳은 다녀온 것처럼 적지 않아요 */
export function memoText(trip: Trip, photos: readonly PhotoMeta[], date: LocalDate): MemoText {
  const { m, d } = parseDate(date);
  const names = [
    ...trip.visits.filter((visit) => visit.date === date).map((visit) => visit.title),
    ...photos.filter((photo) => photo.tripId === trip.id && photo.date === date).map((photo) => placeById(trip, photo.placeId)?.name ?? ''),
  ].filter((name) => name.trim() !== '');
  return {
    day: `${eachDate(trip.startDate, date).length}일 차`,
    date: `${m}.${d}`,
    weekday: weekdayKo(date),
    fullDate: formatMonthDay(date),
    text: trip.notes.find((note) => note.date === date)?.text.trim() ?? '',
    places: [...new Set(names)].join(' · '),
    photos: photosOfTrip(trip.id, photos.filter((photo) => photo.date === date)).map((photo) => photo.id),
  };
}

/** 사진 아래 손글씨 한 줄: 사진 메모 → 연결된 장소 → 날짜 */
export function photoCaption(trip: Trip, photo: PhotoMeta | undefined): string {
  if (!photo) return trip.destinations[0]?.city ?? trip.name;
  const note = photo.note?.trim();
  if (note) return note;
  const place = placeById(trip, photo.placeId)?.name;
  if (place) return place;
  if (!photo.date) return trip.destinations[0]?.city ?? '';
  const { m, d } = parseDate(photo.date);
  return `${m}.${d}`;
}

// ───────────── 글자가 차지하는 자리 ─────────────

export interface TypeScale {
  /** 종이 한 칸이 몇 px인지 */
  k: number;
  /** 글자 크기 설정 배율 */
  text: number;
}

/** 메모지 안쪽 여백(px)·작은 글씨 한 줄 높이(px, 배율 전) */
const PAD_X = 14;
const PAD_Y = 10;
/** 사진이 있는 메모지의 여백: 사진이 가장자리에 가깝게 */
const PAD_CARD = 9;
const GAP_CARD = 10;
const META = 21;
/** 날짜 줄 오른쪽의 사진 넣기 단추 자리(px) */
const ADD_ROOM = 32;

export function memoFont(look: Pick<Look, 'font' | 'size'>): { px: number; line: number } {
  return { px: 14.5 + look.size * 1.5 + (look.font === 'hand' ? 4 : 0), line: look.font === 'hand' ? 1.25 : 1.5 };
}

/** 한 줄에 놓을 때의 글 너비 (글자 크기 = 1). 한글·한자는 넓고 영문·띄어쓰기는 좁아요 */
function emWidth(text: string): number {
  let width = 0;
  for (const char of text) width += char === ' ' ? 0.26 : (char.codePointAt(0) ?? 0) > 0x2e80 ? 0.9 : 0.56;
  return width;
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** 메모지 안에서 사진과 글의 자리(px). top = 사진이 위, side = 사진이 왼쪽, text = 글만 */
export interface CardShape {
  kind: 'top' | 'side' | 'text';
  photo?: Rect;
  text: Rect;
}

/** 메모지에 보여 줄 그날 사진: 이 다이어리에 따로 붙인 사진은 빼요. 남은 것이 없으면(모두 붙였으면) null = 사진 칸 없음 */
export function cardPhotos(memo: Pick<MemoText, 'photos'>, stuck: ReadonlySet<string>): readonly string[] | null {
  const left = memo.photos.filter((id) => !stuck.has(id));
  return left.length === 0 && memo.photos.length > 0 ? null : left;
}
export const stuckPhotos = (look: Pick<Look, 'items'>): ReadonlySet<string> => new Set(look.items.filter((item) => item.k === 'photo').map((item) => item.ref));

/** 크기에 맞는 메모지 모양. 줄인 메모지처럼 자리가 모자라면 글만 둬요 */
export function cardShape(item: Pick<DecorItem, 'w' | 'h'>, withPhotos: boolean, scale: TypeScale): CardShape {
  const w = item.w * scale.k;
  const h = item.h * scale.k;
  if (withPhotos && item.h >= 200 && item.w >= 180) {
    const inside = { w: w - PAD_CARD * 2, h: h - PAD_CARD * 2 };
    const share = item.h >= 440 ? 0.7 : item.h >= 320 ? 0.63 : 0.52;
    const photoH = Math.round(Math.min(inside.h * share, inside.h - GAP_CARD - (META * 2 + 44) * scale.text));
    return { kind: 'top', photo: { x: PAD_CARD, y: PAD_CARD, w: inside.w, h: photoH }, text: { x: PAD_CARD + 4, y: PAD_CARD + photoH + GAP_CARD, w: inside.w - 8, h: inside.h - photoH - GAP_CARD } };
  }
  if (withPhotos && item.w >= 220 && item.h >= 96) {
    const photoW = Math.round(w * 0.385);
    const x = PAD_CARD + photoW + GAP_CARD;
    return { kind: 'side', photo: { x: PAD_CARD, y: PAD_CARD, w: photoW, h: h - PAD_CARD * 2 }, text: { x, y: PAD_CARD, w: w - x - PAD_CARD - 2, h: h - PAD_CARD * 2 } };
  }
  return { kind: 'text', text: { x: PAD_X, y: PAD_Y, w: w - PAD_X * 2, h: h - PAD_Y * 2 } };
}

export interface MemoFit extends CardShape {
  /** 글이 몇 줄 들어가는지 */
  lines: number;
  /** 장소 줄까지 넣을 수 있는지 */
  places: boolean;
  /** 날짜 줄에 요일까지 들어가는지 */
  weekday: boolean;
  /** 글이 차지하는 자리(종이 칸 수, 메모지 왼쪽 위에서) */
  zone: { l: number; r: number; t: number; b: number };
}

export function memoFit(item: Pick<DecorItem, 'w' | 'h'>, memo: MemoText, look: Pick<Look, 'font' | 'size'>, scale: TypeScale, withPhotos: boolean): MemoFit {
  const shape = cardShape(item, withPhotos, scale);
  let { photo, text } = shape;
  const font = memoFont(look);
  const lineH = font.px * font.line * scale.text;
  const metaH = META * scale.text;
  const room = text.h - metaH;
  const perLine = Math.max(4, text.w / (font.px * scale.text));
  // 낱말째 줄을 바꿔서 줄 끝이 조금 비어요: 한 글자만큼 짧게 봐요
  const need = memo.text ? memo.text.split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil(emWidth(line) / (perLine - 1))), 0) : 0;
  const fits = (withPlaces: boolean) => Math.max(1, Math.floor((room - (withPlaces ? metaH : 0)) / lineH + 0.05));
  const places = memo.places !== '' && (need === 0 || need <= fits(true) || fits(true) === fits(false) || (shape.kind !== 'text' && fits(true) >= 2));
  const lines = fits(places);
  const used = metaH + Math.min(need || (shape.kind === 'side' ? 2 : 1), lines) * lineH + (places ? metaH : 0);
  // 글이 짧으면 남는 자리까지 사진을 키워요
  if (shape.kind === 'top' && photo && used < text.h) {
    const spare = Math.floor(text.h - used);
    photo = { ...photo, h: photo.h + spare };
    text = { ...text, y: text.y + spare, h: text.h - spare };
  }
  const weekday = emWidth(`${memo.day} ${memo.date} ${memo.weekday}`) * 13 * scale.text + 5 + ADD_ROOM <= text.w;
  return { kind: shape.kind, photo, text, lines, places, weekday, zone: { l: (text.x - 4) / scale.k, r: (text.x + text.w) / scale.k, t: (text.y + 1) / scale.k, b: Math.min(item.h, (text.y + used) / scale.k) - 6 } };
}
