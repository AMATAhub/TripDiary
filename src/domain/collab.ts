/**
 * 같이 편집의 작은 규칙들 (순수 함수, React·저장소 없음).
 * - 멤버 색: user_id로 늘 같은 색을 골라요(기기·멤버마다 같은 사람은 같은 색). 색 값은 디자인 토큰 이름이에요.
 * - 편집 중인 칸 경로: presence `field` 문자열 (supabase/README.md §8-5). 서버는 내용을 보지 않아요.
 * - 초대 토큰·주소 검사.
 * - 사본 이름, 닉네임 검사, 최근 변경(누가·언제).
 */
import { dateInTimeZone, formatMonthDay } from './date';
import { LIMITS, type Trip } from './types';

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

// ───────────── 사본 이름 ─────────────

/** 같이 쓰기가 끝나 기기에 남긴 사본 이름 뒤에 붙는 말 (소유자 결정 2026-11-30) */
export const COPY_SUFFIX = ' (내 사본)';

/**
 * 사본 이름: "<이름> (내 사본)". 여행 이름 최대 길이(LIMITS.tripName)를 넘으면 원래 이름을 줄여 맞춰요.
 * 이미 " (내 사본)"으로 끝나면 한 번 더 붙이지 않아요(사본의 사본).
 */
export function detachedCopyName(name: string): string {
  const max = LIMITS.tripName;
  const mark = COPY_SUFFIX.trim();
  const trimmed = name.trim();
  const original = trimmed.endsWith(mark) ? trimmed.slice(0, -mark.length) : trimmed;
  const chars = Array.from(original.trimEnd()); // 이모지 같은 두 칸 글자를 반으로 자르지 않아요
  while (chars.length > 0 && chars.join('').trimEnd().length + COPY_SUFFIX.length > max) chars.pop();
  const base = chars.join('').trimEnd() || '여행';
  return `${base}${COPY_SUFFIX}`;
}

// ───────────── 닉네임 ─────────────

/** 서버 닉네임 최대 글자 수 (profiles.display_name, char_length ≤ 20) */
export const NICKNAME_MAX = 20;

/**
 * 닉네임을 정리해요(앞뒤 공백). 비었거나, 20자(글자 수 기준)를 넘거나, 보이지 않는 제어 문자가 있으면 null.
 * 서버 검사(char_length)와 같게 UTF-16 길이가 아니라 글자 수로 세요.
 */
export function cleanNickname(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed || Array.from(trimmed).length > NICKNAME_MAX || /[\p{Cc}\p{Cf}]/u.test(trimmed)) return null;
  return trimmed;
}

// ───────────── 최근 변경 ─────────────

export interface RecentChange {
  userId: string;
  /** 화면에 쓸 이름: 나면 "나", 멤버면 닉네임, 멤버 목록에 없으면 "전 멤버", 목록을 아직 모르면 "멤버" */
  nickname: string;
  /** 그 항목의 updatedAt (ISO) */
  at: string;
  isMe: boolean;
  /** 멤버 목록에 없는 사람(나갔거나 빠짐). 목록이 비어 있으면(아직 모름) false */
  former: boolean;
  /** "방금" · "n분 전" · "n시간 전" · "11월 30일" */
  when: string;
}

interface MemberName {
  userId: string;
  nickname: string;
  isMe?: boolean;
}

/**
 * 몇 분 전인지 글자로 (1분 안 "방금", 1시간 안 "n분 전", 24시간 안 "n시간 전", 그 뒤 "11월 30일").
 * 기기 시계가 조금 달라 미래 시각이면 "방금"이에요. 날짜는 timeZone 기준이에요.
 */
export function agoLabel(at: string, now: Date, timeZone: string): string {
  const time = Date.parse(at);
  if (Number.isNaN(time)) return '';
  const minutes = Math.floor((now.getTime() - time) / 60_000);
  if (minutes < 1) return '방금';
  if (minutes < 60) return `${minutes}분 전`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)}시간 전`;
  return formatMonthDay(dateInTimeZone(new Date(time), timeZone));
}

/**
 * 여행에서 가장 늦게 고친 항목(장소·일정·방문·감상·경비·준비물)의 사람과 시각 — "최근 변경: {닉네임} · n분 전".
 * - updatedBy와 updatedAt이 둘 다 있는 항목만 세요. 여행 정보(이름·날짜)에는 updatedBy가 없어 빠져요.
 * - 나도 셈에 넣어요(내가 마지막이면 "나"). 남만 보고 싶으면 화면이 isMe로 거르면 돼요.
 * - 같은 시각이면 먼저 찾은 것(장소 → … → 준비물 순)을 써요.
 * - 고친 사람이 있는 항목이 없으면 null.
 * @param me 내 계정 id (members의 isMe가 없을 때 대신 써요)
 * @param timeZone "11월 30일" 날짜를 셀 시간대 (기본: 여행 시간대)
 */
export function recentChange(trip: Trip, members: readonly MemberName[], now: Date, options: { me?: string | null; timeZone?: string } = {}): RecentChange | null {
  const lists: readonly (readonly { updatedBy?: string; updatedAt?: string }[] | undefined)[] = [trip.places, trip.schedule, trip.visits, trip.notes, trip.expenses, trip.packing];
  let latest: { userId: string; at: string } | null = null;
  for (const list of lists) {
    for (const item of list ?? []) {
      if (!item.updatedBy || !item.updatedAt || Number.isNaN(Date.parse(item.updatedAt))) continue;
      if (!latest || Date.parse(item.updatedAt) > Date.parse(latest.at)) latest = { userId: item.updatedBy, at: item.updatedAt };
    }
  }
  if (!latest) return null;
  const userId = latest.userId.toLowerCase();
  const member = members.find((item) => item.userId.toLowerCase() === userId);
  const isMe = Boolean(member?.isMe) || (!!options.me && options.me.toLowerCase() === userId);
  const former = !isMe && !member && members.length > 0;
  const nickname = isMe ? '나' : member ? member.nickname : former ? '전 멤버' : '멤버';
  return { userId, nickname, at: latest.at, isMe, former, when: agoLabel(latest.at, now, options.timeZone ?? trip.timezone) };
}
