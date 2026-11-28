/** 장소의 현지어 번역(Place.local)을 다루는 순수 함수. 한국어 원문은 건드리지 않아요. */
import type { Place, PlaceLocal } from '@/domain/types';

export type LocalField = 'name' | 'address' | 'note';

export const LOCAL_FIELDS: readonly LocalField[] = ['name', 'address', 'note'];
export const LOCAL_FIELD_LABEL: Readonly<Record<LocalField, string>> = { name: '이름', address: '주소', note: '메모' };
/** 버튼 이름에 쓰는 목적격 ("몽마르트르 이름을 프랑스어로") */
export const LOCAL_FIELD_OBJECT: Readonly<Record<LocalField, string>> = { name: '이름을', address: '주소를', note: '메모를' };
/** 번역문은 원문보다 길어질 수 있어서 스키마 상한(placeLocalSchema)과 맞춰요 */
export const LOCAL_FIELD_MAX: Readonly<Record<LocalField, number>> = { name: 200, address: 400, note: 2000 };

/** 한국어 원문 */
export function originalOf(place: Pick<Place, 'name' | 'address' | 'note'>, field: LocalField): string {
  return (field === 'name' ? place.name : field === 'address' ? (place.address ?? '') : place.note).trim();
}

export function localTextOf(local: PlaceLocal | undefined, field: LocalField): string {
  return local?.[field]?.trim() ?? '';
}

/** 값이 있는 칸만 */
export function localEntries(local: PlaceLocal | undefined): { field: LocalField; text: string }[] {
  return LOCAL_FIELDS.map((field) => ({ field, text: localTextOf(local, field) })).filter((entry) => entry.text !== '');
}

/** 이 언어로 저장하면 지워지는 다른 언어의 번역 칸 수 (같은 칸은 덮어쓰니 세지 않아요) */
export function droppedByLangChange(local: PlaceLocal | undefined, lang: string, field: LocalField): number {
  if (!local || local.lang === lang) return 0;
  return localEntries(local).filter((entry) => entry.field !== field).length;
}

/**
 * 한 칸의 번역을 저장한 새 local. 언어가 달라지면 이전 번역은 버려요(한 장소의 번역은 언어 하나).
 * source: 같은 언어 안에서 기계 번역과 직접 넣은 글이 섞이면 'user'.
 */
export function applyLocalField(local: PlaceLocal | undefined, field: LocalField, lang: string, text: string, source: PlaceLocal['source'], at: string): PlaceLocal {
  const value = text.trim().slice(0, LOCAL_FIELD_MAX[field]);
  const base = local && local.lang === lang ? local : undefined;
  const others = base ? localEntries(base).filter((entry) => entry.field !== field) : [];
  const mixed = source === 'user' || (others.length > 0 && base?.source === 'user');
  return { ...(base ?? {}), lang, [field]: value, source: mixed ? 'user' : 'machine', at };
}

/** 한 칸을 지운 새 local. 남은 칸이 없으면 undefined (장소에서 local 자체를 빼요). */
export function clearLocalField(local: PlaceLocal | undefined, field: LocalField): PlaceLocal | undefined {
  if (!local) return undefined;
  const next: PlaceLocal = { ...local };
  delete next[field];
  return localEntries(next).length > 0 ? next : undefined;
}

export function sourceLabel(source: PlaceLocal['source']): string {
  return source === 'machine' ? '기계 번역' : '직접 넣음';
}
