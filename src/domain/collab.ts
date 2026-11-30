/**
 * 같이 편집의 작은 규칙들 (순수 함수, React·저장소 없음).
 * - 멤버 색: user_id로 늘 같은 색을 골라요(기기·멤버마다 같은 사람은 같은 색). 색 값은 디자인 토큰 이름이에요.
 * - 편집 중인 칸 경로: presence `field` 문자열 (supabase/README.md §8-5). 서버는 내용을 보지 않아요.
 * - 초대 토큰·주소 검사.
 */

/** 멤버 표시 색 (디자인 토큰 이름). 화면은 `var(<토큰>)`으로 써요. 토큰 정의는 src/ui/tokens.css(라이트·다크). */
export const PRESENCE_COLORS = ['--presence-1', '--presence-2', '--presence-3', '--presence-4', '--presence-5', '--presence-6'] as const;
export type PresenceColor = (typeof PRESENCE_COLORS)[number];

/** user_id → 색 (FNV-1a 해시, 대소문자 무시). 같은 id는 어느 기기에서나 같은 색이에요. */
export function presenceColor(userId: string): PresenceColor {
  let hash = 0x811c9dc5;
  for (const char of userId.toLowerCase()) {
    hash ^= char.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return PRESENCE_COLORS[hash % PRESENCE_COLORS.length] as PresenceColor;
}

/** 편집 중인 칸 경로를 만들어요. 예: fieldPath('places', 'p1', 'name') → 'places.p1.name', fieldPath('trip', 'name') → 'trip.name' */
export type FieldScope = 'trip' | 'places' | 'schedule' | 'visits' | 'notes' | 'expenses' | 'packing';
export function fieldPath(scope: 'trip', field: string): string;
export function fieldPath(scope: Exclude<FieldScope, 'trip'>, itemId: string, field?: string): string;
export function fieldPath(scope: FieldScope, a: string, b?: string): string {
  return [scope, a, b].filter((part): part is string => typeof part === 'string' && part.length > 0).join('.').slice(0, FIELD_MAX);
}

export const FIELD_MAX = 200;

/** 남이 보낸 presence 값은 믿지 않아요: 문자열·길이·글자를 확인해요. 쓸 수 없으면 null */
export function cleanField(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > FIELD_MAX || /[\p{Cc}\p{Cf}]/u.test(trimmed)) return null;
  return trimmed;
}

/** 편집 링크 토큰 (서버가 만든 64자 16진수) */
export const JOIN_TOKEN_PATTERN = /^[0-9a-f]{64}$/;

export function isInviteToken(value: string): boolean {
  return JOIN_TOKEN_PATTERN.test(value);
}

/** 이메일 초대 주소를 정리해요(앞뒤 공백·소문자). 형식이 틀리면 null (서버 검사와 같은 규칙) */
export function normalizeInviteEmail(value: string): string | null {
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return null;
  return email;
}

/** 초대 링크 주소: `<origin>/join/<토큰>` */
export function joinUrl(origin: string, token: string): string {
  return `${origin.replace(/\/+$/, '')}/join/${token}`;
}

/** Realtime 비공개 채널 이름 (README §8-5): trip:<소유자 uuid 소문자>:<여행 id> */
export function tripTopic(ownerId: string, tripId: string): string {
  return `trip:${ownerId.toLowerCase()}:${tripId}`;
}

/** 같이 편집 최대 인원 (소유자 포함) */
export const MAX_TRIP_MEMBERS = 10;
