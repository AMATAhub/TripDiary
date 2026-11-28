/**
 * 파일에서 읽은 여행을 앱에 넣기 전에 한 번 더 다듬어요.
 * zod 스키마는 모양만 보니까, 화면에서 위험하거나 깨질 수 있는 값(외부 이미지 주소,
 * javascript: 링크, 서로 맞지 않는 참조, 중복 id)은 여기서 걸러요.
 */
import type { SkipReason } from '@/domain/legacy';
import {
  type DayNote,
  type Place,
  type ScheduleItem,
  type Trip,
  type Visit,
  dayNoteSchema,
  placeSchema,
  scheduleItemSchema,
  tripSchema,
  visitSchema,
} from '@/domain/types';

const ASSET_RE = /^asset:\/(?:img|bg)\/[A-Za-z0-9_-]+(?:\.[A-Za-z0-9]+)+$/;
const PHOTO_RE = /^photo:[^\s/:]{1,80}$/;
const ART_RE = /^art:[^\s<>"'`]{0,120}$/;

/** 앱이 그릴 수 있는 이미지 참조만 남겨요: asset:/img|bg/파일, photo:<id>, art:<seed>. 나머지는 버려요. */
export function sanitizeImageRef(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 200) return undefined;
  if (ASSET_RE.test(value) && !value.includes('..')) return value;
  if (PHOTO_RE.test(value) || ART_RE.test(value)) return value;
  return undefined;
}

/** http(s) 주소만 남겨요 (javascript:, data: 같은 링크 차단). */
export function sanitizeUrl(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 500) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? value : undefined;
  } catch {
    return undefined;
  }
}

export function photoIdOf(ref: string | undefined): string | undefined {
  return ref?.startsWith('photo:') ? ref.slice(6) : undefined;
}

function isObj(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function issueText(error: { issues: ReadonlyArray<{ path: PropertyKey[]; message: string }> }): string {
  const issue = error.issues[0];
  if (!issue) return '형식이 맞지 않아요';
  const path = issue.path.map(String).join('.');
  return path ? `${path}: ${issue.message}` : issue.message;
}

function keepValid<T>(
  items: unknown,
  parse: (item: unknown) => { success: true; data: T } | { success: false; error: { issues: ReadonlyArray<{ path: PropertyKey[]; message: string }> } },
  keyOf: (item: T) => string,
  label: string,
  skip: (what: string, reason: string) => void,
): T[] {
  if (!Array.isArray(items)) return [];
  const out: T[] = [];
  const seen = new Set<string>();
  items.forEach((item, index) => {
    const result = parse(item);
    if (!result.success) {
      skip(`${label} ${index + 1}번째`, issueText(result.error));
      return;
    }
    const key = keyOf(result.data);
    if (seen.has(key)) {
      skip(`${label} ${index + 1}번째`, '같은 식별자가 이미 있어요');
      return;
    }
    seen.add(key);
    out.push(result.data);
  });
  return out;
}

/**
 * 새 형식 여행 하나를 검증해요. 여행 전체가 스키마에 맞지 않으면 항목 단위로 걸러서 다시 시도하고,
 * 그래도 안 되면 null. 참조(일정→장소, 방문→장소)와 이미지·링크도 정리해요.
 */
export function sanitizeTrip(raw: unknown, index: number): { trip: Trip | null; skipped: SkipReason[] } {
  const name = isObj(raw) && typeof raw.name === 'string' ? raw.name.slice(0, 60) : `${index + 1}번째`;
  const label = `여행 ‘${name}’`;
  const skipped: SkipReason[] = [];
  const skip = (what: string, reason: string) => skipped.push({ what: `${label} · ${what}`, reason });
  if (!isObj(raw)) return { trip: null, skipped: [{ what: `${index + 1}번째 여행`, reason: '여행 정보가 아니에요' }] };

  const places = keepValid<Place>(raw.places, (item) => placeSchema.safeParse(item), (item) => item.id, '장소', skip);
  const placeIds = new Set(places.map((place) => place.id));
  const schedule = keepValid<ScheduleItem>(raw.schedule, (item) => scheduleItemSchema.safeParse(item), (item) => item.id, '일정', skip).filter((item, i) => {
    if (placeIds.has(item.placeId)) return true;
    skip(`일정 ${i + 1}번째`, '연결된 장소가 없어요');
    return false;
  });
  const visits = keepValid<Visit>(raw.visits, (item) => visitSchema.safeParse(item), (item) => item.id, '방문 기록', skip).map((visit) => {
    if (visit.placeId && !placeIds.has(visit.placeId)) {
      const { placeId: _drop, ...rest } = visit;
      void _drop;
      return rest;
    }
    return visit;
  });
  const notes = keepValid<DayNote>(raw.notes, (item) => dayNoteSchema.safeParse(item), (item) => item.date, '하루 메모', skip);

  const candidate = {
    ...raw,
    cover: sanitizeImageRef(raw.cover),
    lodging: isObj(raw.lodging) && typeof raw.lodging.name === 'string' ? { name: raw.lodging.name.slice(0, 80), image: sanitizeImageRef(raw.lodging.image) } : undefined,
    places: places.map((place) => ({ ...place, image: sanitizeImageRef(place.image), url: sanitizeUrl(place.url) })),
    schedule,
    visits,
    notes,
  };
  const parsed = tripSchema.safeParse(candidate);
  if (!parsed.success) return { trip: null, skipped: [...skipped, { what: label, reason: issueText(parsed.error) }] };
  return { trip: parsed.data, skipped };
}
