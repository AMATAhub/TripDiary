/**
 * 다이어리 한 권의 배치 (React 없는 순수 함수).
 * - 종이 한 장은 350 × 530 칸. 저장하는 위치·크기도 이 칸 수라서 화면 크기가 바뀌어도 그대로예요.
 * - 꾸미지 않은 여행은 사진·메모지·테이프만 자동으로 배치하고(같은 여행은 늘 같은 모양), 꾸민 여행은 저장한 배치를 지금 기록에 맞춰요.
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

const FIRST_MEMO = box(24, 346, 302, 160);
const FIRST_PHOTOS = [box(26, 100, 206, 198, -3), box(208, 176, 120, 152, 5)] as const;
/** 둘째 장부터 메모지 세 장. 스티커 없이도 빈자리가 남지 않게 폭을 꽉 채우고, 홀수·짝수 장은 기울기만 거울이에요 */
const MEMOS_A = [box(24, 30, 302, 152, -1), box(24, 196, 302, 130), box(24, 342, 302, 160, 1)] as const;
const MEMOS_B = [box(24, 30, 302, 152, 1), box(24, 196, 302, 130), box(24, 342, 302, 160, -1)] as const;
/** 마지막 메모지 장에 자리가 남으면 사진으로 채워요 (메모지가 한 장일 때, 두 장일 때. 짝수 장은 거울 모양) */
const FILL_PHOTO: Readonly<Record<number, Box>> = { 1: box(34, 204, 282, 292, -2), 2: box(34, 342, 282, 160, 2) };
/** 사진 장: 사진 수마다 한 장을 꽉 채우는 자리 */
const ALBUM_PHOTOS: Readonly<Record<number, readonly Box[]>> = {
  1: [box(34, 36, 282, 458, -2)],
  2: [box(24, 30, 302, 226, -2), box(24, 276, 302, 226, 2)],
  3: [box(24, 30, 302, 226, -2), box(24, 276, 144, 226, 2), box(182, 276, 144, 226, -2)],
};
const ALBUM_MAX = 3;

function sticker(id: string, ref: string, p: number, x: number, y: number, w: number, r: number): DecorItem {
  return { id, k: 'sticker', ref, p, x, y, w, h: Math.round(w * stickerRatio(ref)), r };
}
function tape(id: string, ref: string, p: number, x: number, y: number, w: number, r: number, h = 24): DecorItem {
  return { id, k: 'tape', ref, p, x, y, w, h, r };
}

/** 메모지가 들어가는 장 수: 첫 장에 첫날, 그 뒤 한 장에 사흘씩 */
function memoPages(days: number): number {
  return 1 + Math.ceil(Math.max(0, days - 1) / 3);
}
const evenUp = (count: number): number => count + (count % 2);

/** 메모지 자리: 며칠째인지로 정해요 */
function memoSlot(index: number): { p: number; box: Box } {
  if (index === 0) return { p: 0, box: FIRST_MEMO };
  const p = 1 + Math.floor((index - 1) / 3);
  return { p, box: (p % 2 === 1 ? MEMOS_A : MEMOS_B)[(index - 1) % 3] as Box };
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

const tapesFirst = (tapes: readonly string[]): DecorItem[] => [tape('t-0-a', tapes[0] as string, 0, 84, 90, 88, -7), tape('t-0-b', tapes[1] as string, 0, 238, 166, 66, 9, 22)];
const stickersFirst = (slots: StickerSlots): DecorItem[] => [
  sticker('s-0-a', slots.a, 0, 256, 82, 70, 12),
  sticker('s-0-b', slots.b, 0, 18, 300, 44, 0),
  sticker('s-0-l', slots.l, 0, 66, 304, 118, -3),
  sticker('s-0-c', slots.c, 0, 262, 452, 70, 6),
  sticker('s-0-d', slots.d, 0, 38, 456, slots.d.startsWith('w-') ? 76 : 56, -6),
];

const mirrored = (p: number) => {
  const mirror = p % 2 === 0;
  return { at: (x: number, w: number) => (mirror ? PAGE_W - x - w : x), turn: (r: number) => (mirror ? -r : r) };
};

/** 둘째 테이프는 셋째 칸 위에, 메모지가 한 장뿐인 장(alone)에서는 그 아래 사진 위에 붙여요 */
function tapesMemos(tapes: readonly string[], p: number, alone: boolean): DecorItem[] {
  const { at, turn } = mirrored(p);
  return [tape(`t-${p}-a`, tapes[2] as string, p, at(80, 86), 11, 86, turn(-3)), tape(`t-${p}-b`, tapes[1] as string, p, at(226, 76), alone ? 194 : 332, 76, turn(4), 22)];
}

function stickersMemos(base: StickerSlots, p: number, pool: readonly string[]): DecorItem[] {
  // 첫 메모지 장은 정해 둔 스티커, 그다음 장부터는 묶음에서 이어 골라 같은 스티커가 되풀이되지 않게 해요
  const next = (index: number) => pool[((p - 2) * 5 + index) % pool.length] as string;
  const slots = p < 2 ? base : { ...base, f: next(0), g: next(1), h: next(2), i: next(3), j: next(4), k: ['w-best', 'w-pic', 'w-yum'][p % 3] as string };
  // 아주 긴 여행은 뒤쪽 장을 가볍게 꾸며요(한 권에 붙일 수 있는 조각 수가 정해져 있어요)
  const light = p >= FULL_DRESS_PAGES;
  const { at, turn } = mirrored(p);
  const s = (key: keyof StickerSlots, x: number, y: number, w: number, r: number) => sticker(`s-${p}-${key}`, slots[key], p, at(x, w), y, w, turn(r));
  return [
    s('f', 226, 26, 102, 4),
    ...(light ? [] : [s('g', 246, 132, 54, -8), s('h', 274, 288, 56, 10), s('i', 14, 338, 86, -6), s('j', 16, 432, 86, 5), s('k', 234, 484, 86, -5)]),
  ];
}

const tapesAlbum = (tapes: readonly string[], p: number): DecorItem[] => [tape(`t-${p}-a`, tapes[0] as string, p, 132, 20, 86, -4)];
const stickersAlbum = (slots: StickerSlots, p: number): DecorItem[] => [
  sticker(`s-${p}-f`, slots.f, p, 236, 44, 84, 6),
  sticker(`s-${p}-l`, slots.l, p, 214, 224, 112, -4),
  sticker(`s-${p}-i`, slots.i, p, 20, 230, 86, -7),
  sticker(`s-${p}-j`, slots.j, p, 236, 412, 84, 6),
];

/** 메모지가 홀수 장이면 마지막에 사진 장을 한 장 더해 늘 두 장씩 펼쳐지게 해요 */
function pageCountFor(days: number): { memo: number; total: number } {
  const memo = memoPages(days);
  return { memo, total: evenUp(memo) };
}

/** 자동 배치에 붙는 장식은 테이프뿐이에요. 스티커는 직접 붙이거나 "알아서 꾸미기"를 눌렀을 때만 붙어요(소유자 결정 2026-12-22) */
export function autoTapes(mood: string, days: number): DecorItem[] {
  const { tapes } = moodOf(mood);
  const { memo, total } = pageCountFor(days);
  const out = tapesFirst(tapes);
  for (let p = 1; p < memo; p += 1) out.push(...tapesMemos(tapes, p, p === memo - 1 && (days - 1) % 3 === 1));
  if (total > memo) out.push(...tapesAlbum(tapes, memo));
  return out;
}

/** "알아서 꾸미기"가 붙이는 스티커 */
export function autoStickers(mood: string, theme: StickerTheme, days: number): DecorItem[] {
  const { id } = moodOf(mood);
  const slots = slotsFor(id, theme);
  const used = new Set(Object.values(slots));
  const all = shufflePool(id, theme);
  const pool = [...all.filter((ref) => !used.has(ref)), ...all.filter((ref) => used.has(ref))];
  const { memo, total } = pageCountFor(days);
  const out = stickersFirst(slots);
  for (let p = 1; p < memo; p += 1) out.push(...stickersMemos(slots, p, pool));
  if (total > memo) out.push(...stickersAlbum(slots, memo));
  return out;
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
  const { memo, total } = pageCountFor(dates.length);
  const album = total > memo;
  const left = dates.length > 1 ? (dates.length - 1) % 3 : 0;
  const fill = FILL_PHOTO[left];
  const picked = pickPhotos(trip, photos, FIRST_PHOTOS.length + (fill ? 1 : 0) + (album ? ALBUM_MAX : 0));
  // 사진이 하나도 없으면 사용자가 고른 표지 그림을, 그것도 없으면 빈 사진 자리를 첫 장에 둬요
  const first = picked.length > 0 ? picked.slice(0, 2) : hasCoverPicture(trip) ? [COVER_PHOTO] : [EMPTY_PHOTO];
  if (first.length === 1) first.push(`${EMPTY_PHOTO}2`);
  const rest = picked.slice(fill ? 3 : 2);
  const pages = rest.length > 0 ? rest : [`${EMPTY_PHOTO}3`];
  const items: DecorItem[] = levelled(info, [
    ...first.map((ref, index): DecorItem => ({ id: `p-${index}`, k: 'photo', ref, p: 0, ...(FIRST_PHOTOS[index] as Box) })),
    ...(fill ? [{ id: 'p-fill', k: 'photo', ref: picked[2] ?? `${EMPTY_PHOTO}4`, p: memo - 1, ...(memo % 2 === 1 ? { ...fill, x: PAGE_W - fill.x - fill.w, r: -fill.r } : fill) } satisfies DecorItem] : []),
    ...(album ? pages.map((ref, index): DecorItem => ({ id: `p-${index + 2}`, k: 'photo', ref, p: memo, ...(ALBUM_PHOTOS[pages.length]?.[index] as Box) })) : []),
    ...dates.map((date, index) => memoItem(date, index, info.memos)),
    ...autoTapes(info.id, dates.length),
  ]);
  return { mood: info.id, cover: look.cover ?? autoCover(trip, info.id), paper: look.paper ?? info.paper, font: look.font ?? 'clean', size: look.size ?? 0, items };
}

function memoItem(date: LocalDate, index: number, memos: readonly string[]): DecorItem {
  const slot = memoSlot(index);
  return { id: `m-${date}`, k: 'memo', ref: date, v: memos[index % memos.length], p: slot.p, ...slot.box };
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
      items.push({ id: `m-${date}`, k: 'memo', ref: date, v: info.memos[index % info.memos.length], p, ...((p % 2 === 1 ? MEMOS_A : MEMOS_B)[index % 3] as Box), ...(info.straight ? { r: 0 } : {}) });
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
  /** 화면 낭독기용 날짜 */
  fullDate: string;
  text: string;
  places: string;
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
    date: `${m}.${d} ${weekdayKo(date)}`,
    fullDate: formatMonthDay(date),
    text: trip.notes.find((note) => note.date === date)?.text.trim() ?? '',
    places: [...new Set(names)].join(' · '),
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
export const PAD_Y = 10;
const META = 21;

export function memoFont(look: Pick<Look, 'font' | 'size'>): { px: number; line: number } {
  return { px: 15 + look.size * 1.5 + (look.font === 'hand' ? 4 : 0), line: look.font === 'hand' ? 1.25 : 1.5 };
}

/** 한 줄에 놓을 때의 글 너비 (글자 크기 = 1). 한글·한자는 넓고 영문·띄어쓰기는 좁아요 */
function emWidth(text: string): number {
  let width = 0;
  for (const char of text) width += char === ' ' ? 0.26 : (char.codePointAt(0) ?? 0) > 0x2e80 ? 0.9 : 0.56;
  return width;
}

/** 메모지에 글이 몇 줄 들어가는지, 장소 줄까지 넣을 수 있는지, 글이 어디까지 내려오는지(칸) */
export function memoFit(item: Pick<DecorItem, 'w' | 'h'>, memo: Pick<MemoText, 'text' | 'places'>, look: Pick<Look, 'font' | 'size'>, scale: TypeScale): { lines: number; places: boolean; used: number } {
  const font = memoFont(look);
  const lineH = font.px * font.line * scale.text;
  const metaH = META * scale.text;
  const room = item.h * scale.k - PAD_Y * 2 - metaH;
  const perLine = Math.max(4, (item.w * scale.k - PAD_X * 2) / (font.px * scale.text));
  // 낱말째 줄을 바꿔서 줄 끝이 조금 비어요: 한 글자만큼 짧게 봐요
  const need = memo.text ? memo.text.split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil(emWidth(line) / (perLine - 1))), 0) : 0;
  const fits = (withPlaces: boolean) => Math.max(1, Math.floor((room - (withPlaces ? metaH : 0)) / lineH + 0.05));
  const places = memo.places !== '' && (need === 0 || need <= fits(true) || fits(true) === fits(false));
  const lines = fits(places);
  const used = PAD_Y + metaH + Math.min(need || 1, lines) * lineH + (places ? metaH : 0);
  return { lines, places, used: used / scale.k };
}
