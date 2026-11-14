/**
 * 도메인 타입과 검증 스키마.
 * 저장소·서버·가져오기 파일·공유 일정에서 읽은 데이터는 전부 이 스키마를 통과해야 해요.
 */
import { z } from 'zod';
import { isValidDate, isValidTime, isValidTimeZone } from './date';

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
  updatedAt: zIso,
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
  updatedAt: zIso,
});
export type ScheduleItem = z.infer<typeof scheduleItemSchema>;

export const visitSchema = z.object({
  id: zId,
  date: zDate,
  placeId: zId.optional(),
  title: z.string().trim().min(1).max(LIMITS.placeName),
  time: zTime.optional(),
  memo: z.string().max(LIMITS.memo).default(''),
  updatedAt: zIso,
});
export type Visit = z.infer<typeof visitSchema>;

export const dayNoteSchema = z.object({
  date: zDate,
  text: z.string().max(LIMITS.note),
  updatedAt: zIso,
});
export type DayNote = z.infer<typeof dayNoteSchema>;

export const companionSchema = z.object({
  name: z.string().trim().min(1).max(20),
});
export type Companion = z.infer<typeof companionSchema>;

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
  /** 저장할 때마다 1씩 올라가요. 탭·기기 사이 충돌 감지에 써요. */
  rev: z.number().int().min(0).default(0),
  createdAt: zIso,
  updatedAt: zIso,
}).refine((trip) => trip.startDate <= trip.endDate, { message: '돌아오는 날이 떠나는 날보다 빨라요', path: ['endDate'] });
export type Trip = z.infer<typeof tripSchema>;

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
});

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
  /** 클라우드 동기화를 사용자가 켰는지 (기본은 꺼짐: 내 기기가 먼저) */
  cloudSync: z.boolean().default(false),
  /** 샘플 여행을 숨겼는지 */
  sampleDismissed: z.boolean().default(false),
  blockedAuthors: z.array(z.object({ id: z.string().max(80), name: z.string().max(40) })).max(500).default([]),
  savedShared: z.array(z.string().max(120)).max(500).default([]),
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

export const sharedItinerarySchema = z.object({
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

export function newId(prefix: string): string {
  const random = typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
    : Math.random().toString(36).slice(2, 18);
  return `${prefix}_${random}`;
}

export function defaultPreferences(): Preferences {
  return preferencesSchema.parse({});
}
