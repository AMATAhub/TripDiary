/**
 * 다이어리 꾸미기 재료 목록 (React 없는 자료). 색·무늬는 scrap.module.css가 이름(data-*)으로 칠해요.
 * 스티커 그림은 모두 직접 그린 것이에요(public/img/stickers).
 * 재료 이름은 저장돼요(Trip.decor): 이름을 바꾸거나 지우지 말고 더하기만 해요.
 */

export type MoodId = 'glass' | 'sea' | 'mong' | 'vint' | 'kit';
export type StickerTheme = 'japan' | 'beach' | 'city';

export interface MoodInfo {
  id: MoodId;
  name: string;
  sub: string;
  /** 고르는 목록에 보일지. 꺼 둔 분위기도 이미 쓴 다이어리는 그대로 그려요 */
  enabled: boolean;
  paper: PaperId;
  /** 메모지·테이프 이름 (순서대로 자동 배치에 써요) */
  memos: readonly string[];
  tapes: readonly string[];
  /** 사진과 메모지를 기울이지 않고 반듯하게 놓아요 */
  straight?: boolean;
  /** 분위기 카드에 보일 스티커 두 개 */
  sample: readonly [string, string];
}

export const MOODS: readonly MoodInfo[] = [
  // 기본 (소유자 결정 2026-12-22): 앱의 다른 화면과 같은 반투명 유리 카드. 표지에는 여행 사진이 은은하게 비쳐요
  { id: 'glass', name: '유리', sub: '여행 사진이 비치는 유리판', enabled: true, straight: true, paper: 'glass', memos: ['glass0', 'glass1', 'glass2', 'glass3'], tapes: ['glass0', 'glass1', 'glass2'], sample: ['camera', 'maple'] },
  { id: 'sea', name: '바다', sub: '하늘색 체크와 모눈종이', enabled: true, paper: 'grid', memos: ['sea0', 'sea1', 'sea2', 'sea3'], tapes: ['sea0', 'sea1', 'sea2'], sample: ['boat', 'maple'] },
  // 몽글은 재료까지 함께 두되 아직 고를 수 없어요 (소유자 결정 2026-12-22). 켤 때는 enabled만 true로 바꿔요
  { id: 'mong', name: '몽글', sub: '파스텔 체크와 둥근 스티커', enabled: false, paper: 'grid', memos: ['mong0', 'mong1', 'mong2', 'mong3'], tapes: ['mong0', 'mong1', 'mong2'], sample: ['ribbon', 'fox'] },
  { id: 'vint', name: '빈티지', sub: '가죽 표지와 우표, 편지', enabled: true, paper: 'cream', memos: ['vint0', 'vint1', 'vint2', 'vint3'], tapes: ['vint0', 'vint1', 'vint2'], sample: ['stamp', 'letter'] },
  { id: 'kit', name: '키치', sub: '진한 색과 굵은 선, 큰 리본', enabled: true, paper: 'dot', memos: ['kit0', 'kit1', 'kit2', 'kit3'], tapes: ['kit0', 'kit1', 'kit2'], sample: ['bow', 'cherry'] },
];

export const DEFAULT_MOOD: MoodId = 'glass';

export function moodOf(id: string | undefined): MoodInfo {
  return MOODS.find((mood) => mood.id === id) ?? (MOODS[0] as MoodInfo);
}

export const ENABLED_MOODS: readonly MoodInfo[] = MOODS.filter((mood) => mood.enabled);

export type PaperId = 'glass' | 'grid' | 'line' | 'dot' | 'cream' | 'pink' | 'plain';
export const PAPERS: readonly { id: PaperId; name: string }[] = [
  { id: 'glass', name: '유리' },
  { id: 'grid', name: '모눈' },
  { id: 'line', name: '줄' },
  { id: 'dot', name: '도트' },
  { id: 'cream', name: '크림' },
  { id: 'pink', name: '분홍 모눈' },
  { id: 'plain', name: '무지' },
];

export interface CoverInfo {
  id: string;
  name: string;
  enabled: boolean;
}
export const COVERS: readonly CoverInfo[] = [
  { id: 'glass', name: '유리', enabled: true },
  { id: 'sea', name: '바다 체크', enabled: true },
  { id: 'mint', name: '민트 줄무늬', enabled: true },
  { id: 'cheese', name: '치즈 체커', enabled: true },
  { id: 'lilac', name: '라일락 모눈', enabled: true },
  { id: 'vint', name: '가죽', enabled: true },
  { id: 'kit', name: '키치 체커', enabled: true },
  { id: 'mong', name: '분홍 체크', enabled: false },
];

export const paperId = (id: string): PaperId => PAPERS.find((paper) => paper.id === id)?.id ?? 'grid';
export const coverId = (id: string): string => COVERS.find((cover) => cover.id === id)?.id ?? 'sea';

export const MEMOS: readonly string[] = ENABLED_MOODS.flatMap((mood) => mood.memos);
export const TAPES: readonly string[] = ENABLED_MOODS.flatMap((mood) => mood.tapes);
const ALL_MEMOS = new Set(MOODS.flatMap((mood) => mood.memos));
const ALL_TAPES = new Set(MOODS.flatMap((mood) => mood.tapes));
export const memoId = (id: string | undefined): string => (id && ALL_MEMOS.has(id) ? id : 'sea0');
export const isTape = (id: string): boolean => ALL_TAPES.has(id);

interface StickerInfo {
  name: string;
  /** 그림 칸 수 (흰 테두리 포함). 글자 스티커만 가로로 길어요 */
  w: number;
  h: number;
}
const square = (name: string): StickerInfo => ({ name, w: 118, h: 118 });
const word = (name: string, w: number): StickerInfo => ({ name: `${name} 글자`, w, h: 74 });

export const STICKERS: Readonly<Record<string, StickerInfo>> = {
  maple: square('단풍잎'),
  torii: square('도리이'),
  matcha: square('말차'),
  dango: square('당고'),
  fox: square('여우'),
  pagoda: square('탑'),
  palm: square('야자수'),
  turtle: square('거북이'),
  shell: square('조개'),
  coconut: square('코코넛'),
  tarsier: square('안경원숭이'),
  boat: square('돛단배'),
  heart: square('하트'),
  star: square('별'),
  ribbon: square('리본'),
  daisy: square('데이지'),
  cloud: square('구름'),
  clover: square('네잎클로버'),
  sparkle: square('반짝이'),
  camera: square('카메라'),
  plane: square('비행기'),
  cake: square('케이크'),
  bunny: square('토끼'),
  cat: square('고양이'),
  bag: square('여행 가방'),
  sun: square('해'),
  stamp: square('우표'),
  ticket: square('비행기 표'),
  seal: square('실링 왁스'),
  postmark: square('소인'),
  coffee: square('커피'),
  film: square('필름'),
  lavender: square('라벤더'),
  letter: square('편지'),
  compass: square('나침반'),
  cherry: square('체리'),
  smile: square('웃는 꽃'),
  checkheart: square('체크 하트'),
  bolt: square('번개'),
  berry: square('딸기'),
  bow: square('큰 리본'),
  disco: square('미러볼'),
  'w-again': word('또 가고 싶다', 184),
  'w-yum': word('맛있다', 122),
  'w-best': word('최고의 하루', 172),
  'w-pic': word('오늘의 한 장', 178),
  'w-first': word('첫날', 104),
  'w-memo': word('여행의 기록', 168),
  'w-post': word('AIR MAIL', 158),
  'w-crush': word('심쿵', 110),
  'w-wow': word('대박 하루', 154),
};

export const isSticker = (id: string): boolean => Object.hasOwn(STICKERS, id);
export const isWord = (id: string): boolean => id.startsWith('w-');
export const stickerSrc = (id: string): string => `/img/stickers/${id}.webp`;
export const stickerRatio = (id: string): number => {
  const info = STICKERS[id];
  return info ? info.h / info.w : 1;
};
/** 새로 붙일 때의 너비 */
export const stickerWidth = (id: string): number => (isWord(id) ? Math.round((STICKERS[id]?.w ?? 150) * 0.68) : 72);

export interface StickerGroup {
  id: string;
  name: string;
  items: readonly string[];
}
/** 스티커 서랍. 몽글 전용(리본)은 분위기를 켤 때 '몽글' 묶음으로 함께 보여요 */
export const STICKER_GROUPS: readonly StickerGroup[] = [
  { id: 'basic', name: '기본', items: ['camera', 'plane', 'bag', 'sun', 'cloud', 'star', 'heart', 'sparkle', 'daisy', 'clover', 'cake', 'bunny', 'cat'] },
  { id: 'japan', name: '일본', items: ['maple', 'torii', 'matcha', 'dango', 'fox', 'pagoda'] },
  { id: 'beach', name: '바다', items: ['palm', 'turtle', 'shell', 'coconut', 'tarsier', 'boat'] },
  ...(moodOf('mong').enabled ? [{ id: 'mong', name: '몽글', items: ['ribbon'] }] : []),
  { id: 'vint', name: '빈티지', items: ['stamp', 'ticket', 'seal', 'postmark', 'coffee', 'film', 'lavender', 'letter', 'compass'] },
  { id: 'kit', name: '키치', items: ['cherry', 'smile', 'checkheart', 'bolt', 'berry', 'bow', 'disco'] },
  { id: 'word', name: '글자', items: ['w-again', 'w-yum', 'w-best', 'w-pic', 'w-first', 'w-memo', 'w-post', 'w-crush', 'w-wow'] },
];

/** 자동 배치에서 자리마다 붙이는 스티커 (a~l 자리는 layout.ts) */
export type StickerSlots = Readonly<Record<'a' | 'b' | 'c' | 'd' | 'f' | 'g' | 'h' | 'i' | 'j' | 'k' | 'l', string>>;
const THEME_SLOTS: Record<StickerTheme, StickerSlots> = {
  japan: { a: 'maple', b: 'sparkle', c: 'fox', d: 'w-first', f: 'torii', g: 'daisy', h: 'clover', i: 'dango', j: 'matcha', k: 'w-yum', l: 'w-again' },
  beach: { a: 'palm', b: 'sparkle', c: 'turtle', d: 'w-first', f: 'boat', g: 'shell', h: 'sun', i: 'coconut', j: 'cloud', k: 'w-yum', l: 'w-again' },
  city: { a: 'sun', b: 'sparkle', c: 'camera', d: 'w-first', f: 'plane', g: 'daisy', h: 'clover', i: 'cake', j: 'bag', k: 'w-best', l: 'w-again' },
};
const MOOD_SLOTS: Partial<Record<MoodId, StickerSlots>> = {
  vint: { a: 'stamp', b: 'seal', c: 'coffee', d: 'letter', f: 'ticket', g: 'postmark', h: 'compass', i: 'lavender', j: 'film', k: 'w-post', l: 'w-memo' },
  kit: { a: 'cherry', b: 'bolt', c: 'smile', d: 'w-crush', f: 'bow', g: 'disco', h: 'checkheart', i: 'berry', j: 'cake', k: 'w-yum', l: 'w-wow' },
};
export const slotsFor = (mood: MoodId, theme: StickerTheme): StickerSlots => MOOD_SLOTS[mood] ?? THEME_SLOTS[theme];

/** "알아서 꾸미기"가 섞어 쓰는 그림 스티커 (글자는 빼요) */
export function shufflePool(mood: MoodId, theme: StickerTheme): string[] {
  const groupOf = (id: string) => STICKER_GROUPS.find((group) => group.id === id)?.items ?? [];
  const own = mood === 'vint' || mood === 'kit' ? groupOf(mood) : groupOf('basic');
  return [...(theme === 'city' ? [] : groupOf(theme)), ...own];
}

const BEACH = /보홀|세부|보라카이|팔라완|발리|롬복|다낭|나트랑|푸꾸옥|푸켓|푸껫|끄라비|코사무이|파타야|코타키나발루|랑카위|괌|사이판|하와이|호놀룰루|오키나와|나하|이시가키|미야코|몰디브|칸쿤|니스|산토리니|제주|부산|여수|강릉|속초|시드니|골드코스트|케언즈/;

/** 여행지로 고르는 스티커 묶음: 바닷가 → 일본 → 그 밖의 도시 */
export function themeOf(destinations: readonly { city: string; countryCode: string }[]): StickerTheme {
  if (destinations.some((place) => BEACH.test(place.city))) return 'beach';
  return destinations.some((place) => place.countryCode === '392') ? 'japan' : 'city';
}

type TripLook = { id: string; destinations: readonly { city: string; countryCode: string }[] };

/** 같은 여행이면 늘 같은 수 (표지·스티커를 여행마다 다르게 고를 때) */
function tripHash(trip: { id: string }): number {
  let hash = 0;
  for (const char of trip.id) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0;
  return hash;
}

const AUTO_COVERS: Record<StickerTheme, readonly string[]> = { japan: ['sea', 'cheese', 'lilac'], beach: ['mint', 'sea'], city: ['sea', 'cheese', 'lilac', 'mint'] };

/** 자동 배치의 표지. 유리는 비치는 사진이 여행마다 달라요. 종이 분위기는 책장이 한 가지 무늬가 되지 않게 여행마다 무늬를 골라요(같은 여행은 늘 같은 표지) */
export function autoCover(trip: TripLook, mood: MoodId = DEFAULT_MOOD): string {
  if (mood === 'glass') return 'glass';
  const pool = AUTO_COVERS[themeOf(trip.destinations)];
  return pool[tripHash(trip) % pool.length] as string;
}

/** 책장 표지에 붙일 스티커 두 개: 여행지 묶음에서 여행마다 다르게 */
export function jacketStickers(trip: TripLook): readonly [string, string] {
  const theme = themeOf(trip.destinations);
  const pool = STICKER_GROUPS.find((group) => group.id === (theme === 'city' ? 'basic' : theme))?.items ?? ['sun'];
  const at = tripHash(trip) % pool.length;
  return [pool[at] as string, pool[(at + Math.floor(pool.length / 2)) % pool.length] as string];
}
