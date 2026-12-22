/**
 * 도메인 타입과 검증 스키마.
 * 저장소·서버·가져오기 파일·공유 일정에서 읽은 데이터는 전부 이 스키마를 통과해야 해요.
 */
import './zodConfig';
import { z } from 'zod';
import { isValidDate, isValidTime, isValidTimeZone } from './date';
import { homeLayoutSchema } from './homeLayout';

export const SCHEMA_VERSION = 2; // 1 = 원본(localStorage), 2 = 개선판(IndexedDB)

export const LIMITS = {
  tripName: 60,
  placeName: 80,
  city: 40,
  note: 4000,
  memo: 1000,
  tag: 20,
  maxPlacesPerTrip: 300,
  maxScheduleItems: 600,
  maxTripDays: 120,
  maxPhotoBytes: 20 * 1024 * 1024,
  maxImportBytes: 8 * 1024 * 1024,
  photoNote: 300,
  maxTombstonesPerKind: 2000,
  maxReadNotifications: 300,
  /** 준비물 한 줄 글자 수 · 여행 하나의 준비물 개수 · 저장해 둘 준비물 목록 수 */
  packingItem: 80,
  maxPackingItems: 200,
  maxPackingTemplates: 5,
  packingTemplateName: 30,
  /** 다이어리 꾸미기: 책 한 권에 붙이는 것(사진·메모지·스티커·테이프) 수 */
  maxDecorItems: 400,
} as const;

const zDate = z.string().refine(isValidDate, '날짜 형식이 맞지 않아요');
const zTime = z.string().refine(isValidTime, '시각 형식이 맞지 않아요');
const zTimeZone = z.string().refine(isValidTimeZone, '시간대를 확인해 주세요');
const zIso = z.string().min(10).max(40);
const zId = z.string().min(1).max(80);

export const PLACE_CATEGORIES = ['문화', '자연', '맛집', '카페', '쇼핑', '산책', '숙소', '기타'] as const;
export type PlaceCategory = (typeof PLACE_CATEGORIES)[number];

export const COMPANION_STYLES = ['혼자', '커플', '친구', '가족'] as const;
export const TRIP_THEMES = ['문화', '휴양', '미식', '자연', '쇼핑', '사진', '산책'] as const;

export const destinationSchema = z.object({
  city: z.string().trim().min(1).max(LIMITS.city),
  country: z.string().trim().max(LIMITS.city).default(''),
  /** ISO 3166-1 숫자 코드 (세계지도 데이터의 id). 모르면 비워 둬요. */
  countryCode: z.string().max(3).default(''),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
});
export type Destination = z.infer<typeof destinationSchema>;

/**
 * 현지어(또는 영어) 번역. 한국어 원문(Place.name·address·note)은 그대로 두고 따로 저장해요.
 * lang은 이 번역 전체의 언어 하나예요(다른 언어로 저장하면 이전 번역은 지워져요).
 * source: machine = 번역 서비스(서버 함수)가 만든 것, user = 사람이 번역 사이트 결과를 붙여 넣었거나 고친 것(섞이면 user).
 */
export const placeLocalSchema = z.object({
  lang: z.string().min(2).max(12),
  name: z.string().max(200).optional(),
  address: z.string().max(400).optional(),
  note: z.string().max(2000).optional(),
  source: z.enum(['machine', 'user']),
  at: zIso,
});
export type PlaceLocal = z.infer<typeof placeLocalSchema>;

/** 같이 편집: 마지막으로 고친 멤버의 id (선택) */
const zUpdatedBy = z.string().max(80);

export const placeSchema = z.object({
  id: zId,
  name: z.string().trim().min(1).max(LIMITS.placeName),
  city: z.string().max(LIMITS.city).default(''),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  category: z.enum(PLACE_CATEGORIES).default('기타'),
  /** 머무는 시간(분) */
  stayMinutes: z.number().int().min(10).max(720).default(60),
  /** 1 = 꼭 가요, 2 = 가고 싶어요, 3 = 시간이 남으면 */
  priority: z.union([z.literal(1), z.literal(2), z.literal(3)]).default(2),
  openTime: zTime.optional(),
  closeTime: zTime.optional(),
  /** 영업시간을 사용자가 직접 확인했는지. false면 화면에 "확인 안 됨"으로 표시해요. */
  hoursVerified: z.boolean().default(false),
  /** 예약한 날짜·시각. 있으면 추천 일정이 이 시각을 옮기지 않아요. */
  reservedDate: zDate.optional(),
  reservedTime: zTime.optional(),
  /** asset:/img/…, photo:<id>, art:<seed> */
  image: z.string().max(200).optional(),
  note: z.string().max(LIMITS.memo).default(''),
  url: z.string().max(500).optional(),
  source: z.enum(['sample', 'manual', 'shared', 'provider']).default('manual'),
  /** 장소 공급자(내장 목록 등) 안에서의 id. 같은 장소를 두 번 담지 않게 비교해요. 직접 입력한 장소에는 없어요. */
  providerId: z.string().max(120).optional(),
  /** 공유에서 빼기 (원본 "민감한 위치"). 켜면 공유 일정에 이 장소와 그 일정이 들어가지 않아요. 없으면 false로 봐요. */
  shareExclude: z.boolean().optional(),
  /** 주소 (한국어 원문). 없으면 비어 있는 거예요. 번역해서 현지인에게 보여 줄 때 써요. */
  address: z.string().max(200).optional(),
  /** 현지어·영어 번역. 한국어 원문은 건드리지 않아요. 공유 일정·공유 링크에는 들어가지 않아요. */
  local: placeLocalSchema.optional(),
  updatedAt: zIso,
  /** 마지막으로 고친 멤버(같이 편집, 선택). 없어도 돼요. */
  updatedBy: zUpdatedBy.optional(),
});
export type Place = z.infer<typeof placeSchema>;

export const scheduleItemSchema = z.object({
  id: zId,
  placeId: zId,
  date: zDate,
  start: zTime,
  end: zTime,
  /** 사용자가 고정한 일정. 추천 일정이 시간·날짜를 바꾸지 않아요. */
  fixed: z.boolean().default(false),
  /** 앞 일정에서 여기까지 이동 시간(분) */
  travelMinutes: z.number().int().min(0).max(1440).default(0),
  /** estimated = 직선거리로 추정, user = 사용자가 직접 입력 */
  travelSource: z.enum(['estimated', 'user']).default('estimated'),
  /** 시각을 누가 정했는지. user = 사용자가 직접 시각을 고침 → 추천 일정이 옮기지 않아요. 없으면 auto로 봐요. */
  timeSource: z.enum(['auto', 'user']).optional(),
  updatedAt: zIso,
  /** 마지막으로 고친 멤버(같이 편집, 선택). 없어도 돼요. */
  updatedBy: zUpdatedBy.optional(),
});
export type ScheduleItem = z.infer<typeof scheduleItemSchema>;

export const visitSchema = z.object({
  id: zId,
  date: zDate,
  placeId: zId.optional(),
  title: z.string().trim().min(1).max(LIMITS.placeName),
  time: zTime.optional(),
  memo: z.string().max(LIMITS.memo).default(''),
  /** "다녀왔어요"로 남긴 계획 항목. 같은 장소를 하루에 두 번 가도 맞는 줄에 붙어요. */
  scheduleItemId: zId.optional(),
  updatedAt: zIso,
  /** 마지막으로 고친 멤버(같이 편집, 선택). 없어도 돼요. */
  updatedBy: zUpdatedBy.optional(),
});
export type Visit = z.infer<typeof visitSchema>;

export const dayNoteSchema = z.object({
  date: zDate,
  text: z.string().max(LIMITS.note),
  updatedAt: zIso,
  /** 마지막으로 고친 멤버(같이 편집, 선택). 없어도 돼요. */
  updatedBy: zUpdatedBy.optional(),
});
export type DayNote = z.infer<typeof dayNoteSchema>;

/**
 * 삭제 표식(tombstone). 항목 id(메모는 날짜) → 지운 시각(ISO).
 * 두 탭·두 기기가 같은 여행을 동시에 고칠 때 한쪽에서 지운 항목이 합치면서 되살아나지 않게 해요.
 * 규칙: 항목의 updatedAt이 표식보다 나중이면(지운 뒤 다시 고침) 남고, 아니면 지워져요.
 * 표식은 저장할 때 자동으로 남고(store.putTrip), 90일이 지나면 정리돼요(src/domain/tombstones.ts).
 */
const zTombstoneMap = z
  .record(z.string().min(1).max(80), zIso)
  .refine((value) => Object.keys(value).length <= LIMITS.maxTombstonesPerKind, '삭제 표식이 너무 많아요');
export const tombstonesSchema = z.object({
  places: zTombstoneMap.default({}),
  schedule: zTombstoneMap.default({}),
  visits: zTombstoneMap.default({}),
  notes: zTombstoneMap.default({}),
  /** 같이 편집(2026-11 추가): 옛 기록에는 없어서 {}로 읽어요 */
  expenses: zTombstoneMap.default({}),
  packing: zTombstoneMap.default({}),
});
export type Tombstones = z.infer<typeof tombstonesSchema>;

export const companionSchema = z.object({
  name: z.string().trim().min(1).max(20),
});
export type Companion = z.infer<typeof companionSchema>;

/** 준비물 한 줄 (체크하면 done) */
export const packingItemSchema = z.object({
  id: zId,
  text: z.string().trim().min(1).max(LIMITS.packingItem),
  done: z.boolean().default(false),
  /** 같이 편집: 항목 단위 병합용 시각(2026-11 추가, 선택). 없으면 가장 오래된 값으로 봐요. */
  updatedAt: zIso.optional(),
  /** 마지막으로 고친 멤버(같이 편집, 선택). 없어도 돼요. */
  updatedBy: zUpdatedBy.optional(),
});
export type PackingItem = z.infer<typeof packingItemSchema>;

export const EXPENSE_CATEGORIES = ['교통', '숙박', '여행 준비', '식사', '카페·간식', '관광', '액티비티', '쇼핑', '기념품', '기타'] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

/** 경비 한 건. payer·split은 동행 이름(나 = '나'). split이 비어 있으면 여행에 함께 간 모두가 똑같이 나눠요. */
export const expenseSchema = z.object({
  id: zId,
  title: z.string().trim().max(60).default(''),
  amount: z.number().positive().max(10_000_000_000),
  /** ISO 4217 통화 (KRW, JPY …) */
  currency: z.string().regex(/^[A-Z]{3}$/),
  category: z.enum(EXPENSE_CATEGORIES).catch('기타'),
  date: zDate,
  time: zTime.optional(),
  payer: z.string().trim().min(1).max(20).default('나'),
  split: z.array(z.string().trim().min(1).max(20)).max(13).default([]),
  memo: z.string().max(300).optional(),
  createdAt: zIso,
  updatedAt: zIso,
  /** 마지막으로 고친 멤버(같이 편집, 선택). 없어도 돼요. */
  updatedBy: zUpdatedBy.optional(),
});
export type Expense = z.infer<typeof expenseSchema>;

/** 저장해 두고 꺼내 쓰는 준비물 목록 (이 기기 설정, 최대 5개) */
export const packingTemplateSchema = z.object({
  id: zId,
  name: z.string().trim().min(1).max(LIMITS.packingTemplateName),
  items: z.array(z.string().trim().min(1).max(LIMITS.packingItem)).min(1).max(LIMITS.maxPackingItems),
  updatedAt: zIso,
});
export type PackingTemplate = z.infer<typeof packingTemplateSchema>;

/** 같이 편집 역할. 서버는 viewer 칸만 열어 두고, 화면은 owner·editor만 써요. */
export const TRIP_ROLES = ['owner', 'editor', 'viewer'] as const;
export type TripRole = (typeof TRIP_ROLES)[number];

/** 여행 멤버 (서버에서 받은 목록 한 줄). Trip 안에는 넣지 않아요. 멤버에게는 닉네임만 보여요. */
export const tripMemberSchema = z.object({
  userId: z.string().min(1).max(80),
  nickname: z.string().trim().min(1).max(40),
  role: z.enum(TRIP_ROLES),
  joinedAt: zIso.optional(),
});
export type TripMember = z.infer<typeof tripMemberSchema>;

/**
 * 다이어리 꾸미기(다꾸) 한 조각. 종이 한 장은 가로 350 × 세로 530 칸이고, 위치·크기는 그 칸 수예요(화면 크기와 무관).
 * 글·사진은 담지 않아요: 메모지는 날짜, 사진은 사진 id만 가리켜요(사진 파일은 여행에 담지 않아요).
 * 모르는 종류(k)·재료 이름은 버리지 않고 그리지만 않아요(나중 버전에서 붙인 것을 지키려고).
 */
export const decorItemSchema = z.object({
  id: z.string().min(1).max(40),
  /** sticker | tape | memo | photo */
  k: z.string().min(1).max(12),
  /** 스티커·테이프 재료 이름, 메모지 = 날짜, 사진 = 사진 id 또는 'cover'(여행 표지) */
  ref: zId,
  /** 메모지 종이 이름 */
  v: z.string().max(20).optional(),
  /** 몇째 장 (0부터) */
  p: z.number().int().min(0).max(80),
  x: z.number().int().min(-400).max(800),
  y: z.number().int().min(-600).max(1200),
  w: z.number().int().min(8).max(400),
  h: z.number().int().min(8).max(600),
  r: z.number().int().min(-180).max(180),
});
export type DecorItem = z.infer<typeof decorItemSchema>;

/** 여행 하나의 다이어리 꾸미기 (2026-12 추가, 선택). 공유 일정에는 들어가지 않아요. */
export const diaryDecorSchema = z.object({
  /** 분위기·표지·속지 이름 (모르는 이름이면 기본으로 그려요) */
  mood: z.string().min(1).max(20),
  cover: z.string().min(1).max(20),
  paper: z.string().min(1).max(20),
  font: z.enum(['clean', 'hand']).catch('clean'),
  size: z.union([z.literal(-1), z.literal(0), z.literal(1)]).catch(0),
  /** 직접 꾸미지 않음: 조각은 저장하지 않고 늘 자동으로 배치해요 */
  auto: z.boolean().optional(),
  items: z.array(decorItemSchema).max(LIMITS.maxDecorItems),
  updatedAt: zIso,
});
export type DiaryDecor = z.infer<typeof diaryDecorSchema>;

export const tripSchema = z.object({
  id: zId,
  name: z.string().trim().min(1).max(LIMITS.tripName),
  destinations: z.array(destinationSchema).min(1).max(12),
  startDate: zDate,
  endDate: zDate,
  timezone: zTimeZone,
  /** asset:/img/…, photo:<id>, art:<seed>. 없으면 여행 이름으로 그림을 만들어요. */
  cover: z.string().max(200).optional(),
  /** 누구와: 혼자·커플·친구·가족 */
  companionStyle: z.string().max(LIMITS.tag).default(''),
  /** 여행 스타일 태그 */
  themes: z.array(z.string().max(LIMITS.tag)).max(8).default([]),
  companions: z.array(companionSchema).max(12).default([]),
  budget: z.number().int().min(0).max(1_000_000_000).optional(),
  lodging: z.object({ name: z.string().max(LIMITS.placeName), image: z.string().max(200).optional() }).optional(),
  dayStart: zTime.default('09:00'),
  dayEnd: zTime.default('21:00'),
  archived: z.boolean().default(false),
  /** 샘플(체험) 여행. 통계·지도·공유에서 제외해요. */
  isSample: z.boolean().default(false),
  /** 공유 일정을 복사해 만든 여행이면 출처 */
  origin: z.object({ token: z.string().max(120), title: z.string().max(LIMITS.tripName), author: z.string().max(40) }).optional(),
  places: z.array(placeSchema).max(LIMITS.maxPlacesPerTrip).default([]),
  schedule: z.array(scheduleItemSchema).max(LIMITS.maxScheduleItems).default([]),
  visits: z.array(visitSchema).max(2000).default([]),
  notes: z.array(dayNoteSchema).max(LIMITS.maxTripDays).default([]),
  /** 준비물 체크리스트(2026-11 추가, 선택). 없으면 빈 목록으로 봐요. 형식이 틀리면 버려요(여행 전체는 살려요). 공유 일정에는 들어가지 않아요. */
  packing: z.array(packingItemSchema).max(LIMITS.maxPackingItems).optional().catch(undefined),
  /** 경비(2026-11 추가, 선택). 형식이 틀리면 버려요(여행 전체는 살려요). 공유 일정에는 들어가지 않아요. */
  expenses: z.array(expenseSchema).max(3000).optional().catch(undefined),
  /** 경비 환율: 통화 1단위 = 몇 원 (사용자가 적은 값). 예: { JPY: 9.1 } */
  expenseRates: z.record(z.string().regex(/^[A-Z]{3}$/), z.number().positive().max(1_000_000)).optional().catch(undefined),
  /** 다이어리 꾸미기(2026-12 추가, 선택). 형식이 틀리면 이 칸만 버려요. 합칠 때는 나중에 꾸민 쪽을 써요(merge.ts pickDecor). */
  decor: diaryDecorSchema.optional().catch(undefined),
  /** 지운 항목의 표식. 없거나 형식이 틀리면 표식 없음으로 봐요(여행 전체를 버리지 않아요). */
  deleted: tombstonesSchema.optional().catch(undefined),
  /** 저장할 때마다 1씩 올라가요. 탭·기기 사이 충돌 감지에 써요. */
  rev: z.number().int().min(0).default(0),
  createdAt: zIso,
  updatedAt: zIso,
}).refine((trip) => trip.startDate <= trip.endDate, { message: '돌아오는 날이 떠나는 날보다 빨라요', path: ['endDate'] });
export type Trip = z.infer<typeof tripSchema>;

/** 사진 촬영 순간의 근거 (photoFlow.ts의 TimeSource와 같아요, 확실한 순서) */
export const PHOTO_TIME_SOURCES = ['exif-offset', 'gps-utc', 'place-timezone', 'assumed-trip-tz', 'none'] as const;
/** `YYYY-MM-DDTHH:mm:ssZ` (실제로 있는 날짜·시각) */
const isGpsUtc = (value: string) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:[0-5]\dZ$/.test(value) && isValidDate(value.slice(0, 10)) && isValidTime(value.slice(11, 16));
/** 1900-01-01 ~ 3000-01-01 (epoch ms) */
const PHOTO_INSTANT_RANGE = { min: -2_208_988_800_000, max: 32_503_680_000_000 } as const;

/**
 * 사진 동선에 직접·자동으로 그린 위치 (2026-12 추가). EXIF 위치가 없는 사진만 써요 — EXIF lat·lng·takenAt은 그대로 두고, 이 칸은 추정이에요.
 * time은 촬영 시각이 없는 사진에만 넣어요(사진 날짜 + 이 시각으로 동선에 놓아요). 위치·시각이 모두 없는 사진도 그릴 수 있어요.
 * lat·lng는 둘 다 있거나 둘 다 없어요: 여행지 도시의 위치도 모르면 비워 두고 approx로 둬요(0,0을 넣지 않아요, 2026-12).
 */
export const photoRoutePinSchema = z.object({
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  time: zTime.optional(),
  placeId: zId.optional(),
  /** 장소 좌표가 없어 여행지 도시 좌표로 대신했어요 (동선의 거리·이동 수단을 믿을 수 없어요) */
  approx: z.boolean().optional(),
  source: z.enum(['manual', 'auto']),
  /** 사용자가 날을 옮긴 곳: 사진을 더 올려 순서를 다시 나눌 때 옮기지 않아요 (2026-12 추가) */
  fixed: z.boolean().optional(),
}).refine((pin) => (pin.lat === undefined) === (pin.lng === undefined) && (pin.lat !== undefined || pin.approx === true), { message: '위치를 모르면 approx여야 해요' });
export type PhotoRoutePin = z.infer<typeof photoRoutePinSchema>;

export const photoMetaSchema = z.object({
  id: zId,
  tripId: zId,
  fileName: z.string().max(200),
  /** EXIF 촬영 시각 그대로의 벽시계 값 YYYY-MM-DDTHH:mm:ss (시간대 변환 없음) */
  takenAt: z.string().max(19).optional(),
  /** EXIF OffsetTimeOriginal (+09:00). 없을 수 있어요. */
  offset: z.string().max(6).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  /** 연결된 여행지 현지 날짜 */
  date: zDate.optional(),
  placeId: zId.optional(),
  visitId: zId.optional(),
  /** 어떻게 연결됐는지: time = 촬영 시각, gps = 위치, user = 직접 고름, none = 미연결 */
  linkSource: z.enum(['time', 'gps', 'user', 'none']).default('none'),
  width: z.number().int().min(0).default(0),
  height: z.number().int().min(0).default(0),
  size: z.number().int().min(0).default(0),
  /** 같은 사진 중복 가져오기 방지용 지문 */
  hash: z.string().max(80).default(''),
  /** 사진 메모 (원본 "사진 메모"). 백업에는 들어가고 공유 일정에는 절대 들어가지 않아요. */
  note: z.string().max(LIMITS.photoNote).optional(),
  /** 연결 근거 문장 (예: "사진 위치가 기요미즈데라에서 150m 안이에요."). 직접 연결하면 비워요. */
  evidence: z.array(z.string().max(200)).max(5).optional(),
  /** JSON 백업처럼 사진 파일 없이 정보만 들어온 사진. 앨범에는 "파일 없음" 자리 표시가 나오고, 사진 백업(ZIP)을 가져오면 파일이 채워져요. */
  fileMissing: z.boolean().optional(),
  // ── 사진 흐름 복원(2026-11 추가, 모두 선택). 형식이 틀리면 그 칸만 버려요(사진은 살려요). ──
  /** EXIF GPS 위성 시각(UTC) `YYYY-MM-DDTHH:mm:ssZ` */
  gpsUtc: z.string().max(20).refine(isGpsUtc).optional().catch(undefined),
  /** EXIF Make·Model (기기별 시계 보정용). 보이지 않는 제어·서식 문자(방향 바꾸기 등)는 지워요 */
  device: z.string().overwrite((value) => value.replace(/\p{Cf}/gu, '').replace(/\p{Cc}/gu, ' ')).trim().min(1).max(60).optional().catch(undefined),
  /** 정확한 촬영 순간(epoch ms). timeSource가 근거예요 */
  instant: z.number().int().min(PHOTO_INSTANT_RANGE.min).max(PHOTO_INSTANT_RANGE.max).optional().catch(undefined),
  /** 순간을 어디서 정했는지 (src/domain/photoFlow.ts TimeSource) */
  timeSource: z.enum(PHOTO_TIME_SOURCES).optional().catch(undefined),
  /** 촬영한 곳의 IANA 시간대 */
  localTimezone: zTimeZone.optional().catch(undefined),
  /** 사진 흐름에서 묶인 머문 곳 id */
  stopId: zId.optional().catch(undefined),
  /** 사진 동선 직접·자동 그리기로 정한 추정 위치 (위 photoRoutePinSchema). 형식이 틀리면 이 칸만 버려요 */
  routePin: photoRoutePinSchema.optional().catch(undefined),
  createdAt: zIso,
});
export type PhotoMeta = z.infer<typeof photoMetaSchema>;

export const notificationPrefsSchema = z.object({
  enabled: z.boolean().default(false),
  /** 출발 며칠 전에 알릴지 */
  daysBefore: z.array(z.number().int().min(0).max(30)).max(5).default([7, 1]),
  dailyBriefing: z.boolean().default(true),
  quietStart: zTime.default('22:00'),
  quietEnd: zTime.default('08:00'),
  /** 알림함에서 읽은 알림 id (최근 것만 남겨요) */
  readIds: z.array(z.string().max(160)).max(LIMITS.maxReadNotifications).default([]),
});

/** 사진 연결 기준 범위 (원본 설정 화면과 같아요: 10~2000m, 1~720분) */
export const PHOTO_MATCH_LIMITS = {
  distanceM: { min: 10, max: 2000, default: 150 },
  minutes: { min: 1, max: 720, default: 90 },
} as const;

/** 숫자로 읽을 수 있으면 범위 안으로 맞추고, NaN·빈 값·문자는 기본값으로 (원본 B15: NaN 저장 방지) */
function clampedInt(limits: { min: number; max: number; default: number }) {
  return z.preprocess((value) => {
    const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : Number.NaN;
    if (!Number.isFinite(n)) return limits.default;
    return Math.min(limits.max, Math.max(limits.min, Math.round(n)));
  }, z.number().int().min(limits.min).max(limits.max));
}

export const photoMatchPrefsSchema = z.object({
  /** 사진 GPS가 담은 장소에서 이 거리(m) 안이면 그 장소로 연결해요 */
  distanceM: clampedInt(PHOTO_MATCH_LIMITS.distanceM),
  /** 촬영 시각이 일정·방문 시각과 이 시간(분) 안이면 연결해요 */
  minutes: clampedInt(PHOTO_MATCH_LIMITS.minutes),
});
export type PhotoMatchPrefs = z.infer<typeof photoMatchPrefsSchema>;

export const permissionStateSchema = z.enum(['unknown', 'granted', 'denied', 'unsupported']);
export type PermissionState = z.infer<typeof permissionStateSchema>;

export const preferencesSchema = z.object({
  name: z.string().max(20).default(''),
  /** photo:<id> 형식의 프로필 배경 */
  avatar: z.string().max(200).optional(),
  theme: z.enum(['system', 'light', 'dark']).default('system'),
  notifications: notificationPrefsSchema.default(() => notificationPrefsSchema.parse({})),
  permissions: z.object({
    location: permissionStateSchema.default('unknown'),
    photos: permissionStateSchema.default('unknown'),
    notifications: permissionStateSchema.default('unknown'),
  }).default(() => ({ location: 'unknown' as const, photos: 'unknown' as const, notifications: 'unknown' as const })),
  /**
   * 이 기기에서 클라우드 동기화를 직접 껐는지. 기본은 false — 로그인하면 저절로 동기화해요.
   * (예전 `cloudSync`는 "켰는지"라서 기본값 false와 "직접 끔"을 구별할 수 없어 더 읽지 않아요.)
   */
  cloudSyncOff: z.boolean().default(false),
  /**
   * 여행 사진을 내 계정에 저장할지. 기본(없음)은 로그인한 뒤 새로 넣는 사진을 저절로 저장하고, 그 전에 넣어 둔 사진은 한 번 물어요.
   * on = 전에 넣은 사진까지 모두, new = 새 사진만(물었을 때 "그대로 두기"), off = 이 기기에만(받지도 않아요).
   */
  photoCloud: z.enum(['on', 'new', 'off']).optional().catch(undefined),
  /** 샘플 여행을 숨겼는지 */
  sampleDismissed: z.boolean().default(false),
  blockedAuthors: z.array(z.object({ id: z.string().max(80), name: z.string().max(40) })).max(500).default([]),
  savedShared: z.array(z.string().max(120)).max(500).default([]),
  /** 사진 연결 기준. 형식이 틀리면 기본값(150m · 90분)으로 봐요. */
  photoMatch: photoMatchPrefsSchema
    .default(() => ({ distanceM: PHOTO_MATCH_LIMITS.distanceM.default, minutes: PHOTO_MATCH_LIMITS.minutes.default }))
    .catch(() => ({ distanceM: PHOTO_MATCH_LIMITS.distanceM.default, minutes: PHOTO_MATCH_LIMITS.minutes.default })),
  /** 홈 카드 배치(홈 편집, 이 기기). 없으면 기본 배치. 형식이 통째로 틀리면 버리고 기본 배치로 봐요(설정의 나머지는 살려요). src/domain/homeLayout.ts */
  homeLayout: homeLayoutSchema.optional().catch(undefined),
  /** 디스플레이 서체(고유명사). 없거나 모르는 값이면 기본(Gamja Flower). 이 기기의 선택이고, 앱 코드보다 먼저 읽도록 localStorage `ttotteona:display-font`에도 적어요. */
  displayFont: z.enum(['gamja', 'jua', 'body']).optional().catch(undefined),
  /** 글자 크기 배율(2026-12 추가). 없거나 모르는 값이면 보통. 이 기기의 선택이고, localStorage `ttotteona:text-size`에도 적어요. src/app/textSize.ts */
  textSize: z.enum(['small', 'normal', 'large', 'xlarge']).optional().catch(undefined),
  /** 저장한 준비물 목록(최대 5개, 2026-11 추가). 형식이 틀리면 버려요(설정의 나머지는 살려요). */
  packingTemplates: z.array(packingTemplateSchema).max(LIMITS.maxPackingTemplates).optional().catch(undefined),
  updatedAt: zIso.default('1970-01-01T00:00:00.000Z'),
});
export type Preferences = z.infer<typeof preferencesSchema>;

export const sharedItemSchema = z.object({
  day: z.number().int().min(1).max(LIMITS.maxTripDays),
  start: zTime.optional(),
  name: z.string().trim().min(1).max(LIMITS.placeName),
  category: z.enum(PLACE_CATEGORIES).default('기타'),
  stayMinutes: z.number().int().min(10).max(720).default(60),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  note: z.string().max(300).default(''),
});
export type SharedItem = z.infer<typeof sharedItemSchema>;

/** 공유 일정 payload 모양의 버전. 없던 시절의 공유본은 1로 읽어요. 모양이 바뀌면 올리고 읽는 쪽에서 옛 버전을 바꿔 읽어요. */
export const SHARED_SCHEMA_VERSION = 1;

export const sharedItinerarySchema = z.object({
  schemaVersion: z.number().int().min(1).max(99).default(SHARED_SCHEMA_VERSION),
  token: z.string().min(4).max(120),
  title: z.string().trim().min(1).max(LIMITS.tripName),
  author: z.object({ id: z.string().max(80), name: z.string().max(40) }),
  destinations: z.array(destinationSchema).min(1).max(12),
  timezone: zTimeZone,
  /** 다녀온 달 YYYY-MM */
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  days: z.number().int().min(1).max(LIMITS.maxTripDays),
  companionStyle: z.string().max(LIMITS.tag).default(''),
  themes: z.array(z.string().max(LIMITS.tag)).max(8).default([]),
  cover: z.string().max(200).optional(),
  /** public = 탐색에 노출, link = 주소를 아는 사람만 */
  visibility: z.enum(['public', 'link']).default('link'),
  /** 다른 공유 일정을 복사해 다듬은 것이면 원본 출처 */
  origin: z.object({ token: z.string().max(120), title: z.string().max(LIMITS.tripName), author: z.string().max(40) }).optional(),
  items: z.array(sharedItemSchema).max(LIMITS.maxScheduleItems),
  copies: z.number().int().min(0).default(0),
  isSample: z.boolean().default(false),
  /** 이 기기에서 내놓은 일정이면 원래 여행 id. 같은 여행을 다시 내놓으면 새 링크 대신 이 공유본을 고쳐요. 서버로는 보내지 않아요. */
  tripId: zId.optional(),
  createdAt: zIso,
});
export type SharedItinerary = z.infer<typeof sharedItinerarySchema>;

/** JSON 백업 파일 */
export const backupSchema = z.object({
  app: z.literal('ttotteona'),
  schemaVersion: z.number().int().min(1).max(SCHEMA_VERSION),
  exportedAt: zIso,
  trips: z.array(tripSchema).max(2000),
  photos: z.array(photoMetaSchema).max(100_000).default([]),
  preferences: preferencesSchema.optional(),
});
export type Backup = z.infer<typeof backupSchema>;

export type TripStatus = 'upcoming' | 'ongoing' | 'past' | 'archived';

export const TRIP_STATUS_LABEL: Record<TripStatus, string> = {
  upcoming: '예정',
  ongoing: '여행 중',
  past: '지난 여행',
  archived: '보관',
};

/** 프로필 배경 사진을 사진 저장소에 넣을 때 쓰는 가짜 여행 id (여행 사진 목록·통계에서 빠져요) */
export const PROFILE_PHOTO_TRIP_ID = 'profile';

export function newId(prefix: string): string {
  const random = typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
    : Math.random().toString(36).slice(2, 18);
  return `${prefix}_${random}`;
}

export function defaultPreferences(): Preferences {
  return preferencesSchema.parse({});
}
