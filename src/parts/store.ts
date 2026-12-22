/**
 * 파츠·플래그 고른 값: 이 기기(localStorage)에 저장하고, 바뀌면 화면이 바로 따라와요.
 * 주소에 ?ui=classic 또는 ?ui=tripi를 붙이면 그 탭에서 모든 조각을 한 번에 바꿔 볼 수 있어요(저장하지 않아요).
 */
import { useSyncExternalStore } from 'react';
import { DEFAULT_SKIN, FEATURE_FLAGS, type FeatureFlagId, type Skin, UI_PARTS, type UiPartId } from './registry';

export const PARTS_KEY = 'tripi:parts';
const CHANGE_EVENT = 'tripi:parts-change';

export interface PartsChoice {
  skins: Partial<Record<UiPartId, Skin>>;
  flags: Partial<Record<FeatureFlagId, boolean>>;
}

const EMPTY: PartsChoice = { skins: {}, flags: {} };
const PART_IDS = new Set<string>(UI_PARTS.map((part) => part.id));
const FLAG_IDS = new Set<string>(FEATURE_FLAGS.map((flag) => flag.id));

function isSkin(value: unknown): value is Skin {
  return value === 'classic' || value === 'tripi';
}

/** 저장된 글을 믿지 않고 아는 id·값만 남겨요 (모르는 값은 버려요) */
export function parseChoice(raw: string | null): PartsChoice {
  if (!raw) return EMPTY;
  try {
    const data = JSON.parse(raw) as { skins?: Record<string, unknown>; flags?: Record<string, unknown> } | null;
    const skins: PartsChoice['skins'] = {};
    const flags: PartsChoice['flags'] = {};
    for (const [id, value] of Object.entries(data?.skins ?? {})) if (PART_IDS.has(id) && isSkin(value)) skins[id as UiPartId] = value;
    for (const [id, value] of Object.entries(data?.flags ?? {})) if (FLAG_IDS.has(id) && typeof value === 'boolean') flags[id as FeatureFlagId] = value;
    return { skins, flags };
  } catch {
    return EMPTY;
  }
}

/** 주소의 ?ui= 값 (모든 조각을 한 번에) */
export function skinFromSearch(search: string): Skin | null {
  try {
    const value = new URLSearchParams(search).get('ui');
    return isSkin(value) ? value : null;
  } catch {
    return null;
  }
}

export function resolveSkin(id: UiPartId, choice: PartsChoice, search = ''): Skin {
  return skinFromSearch(search) ?? choice.skins[id] ?? DEFAULT_SKIN;
}

export function resolveFlag(id: FeatureFlagId, choice: PartsChoice): boolean {
  return choice.flags[id] ?? FEATURE_FLAGS.find((flag) => flag.id === id)?.defaultOn ?? false;
}

function storage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

let cachedRaw: string | null | undefined;
let cached: PartsChoice = EMPTY;

export function readChoice(): PartsChoice {
  const raw = storage()?.getItem(PARTS_KEY) ?? null;
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cached = parseChoice(raw);
  }
  return cached;
}

function write(next: PartsChoice): void {
  const empty = Object.keys(next.skins).length === 0 && Object.keys(next.flags).length === 0;
  try {
    if (empty) storage()?.removeItem(PARTS_KEY);
    else storage()?.setItem(PARTS_KEY, JSON.stringify(next));
  } catch {
    // 저장 공간이 막혀도 화면은 그대로 써요
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function setSkin(id: UiPartId, skin: Skin): void {
  const current = readChoice();
  const skins = { ...current.skins };
  if (skin === DEFAULT_SKIN) delete skins[id];
  else skins[id] = skin;
  write({ ...current, skins });
}

export function setAllSkins(skin: Skin): void {
  const current = readChoice();
  const skins: PartsChoice['skins'] = {};
  if (skin !== DEFAULT_SKIN) for (const part of UI_PARTS) skins[part.id] = skin;
  write({ ...current, skins });
}

export function setFlag(id: FeatureFlagId, on: boolean): void {
  const current = readChoice();
  const flags = { ...current.flags };
  if (on === FEATURE_FLAGS.find((flag) => flag.id === id)?.defaultOn) delete flags[id];
  else flags[id] = on;
  write({ ...current, flags });
}

export function resetParts(): void {
  write(EMPTY);
}

function subscribe(listener: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, listener);
  window.addEventListener('storage', listener);
  window.addEventListener('popstate', listener);
  return () => {
    window.removeEventListener(CHANGE_EVENT, listener);
    window.removeEventListener('storage', listener);
    window.removeEventListener('popstate', listener);
  };
}

const readSearch = () => (typeof window !== 'undefined' ? window.location.search : '');

export function usePartsChoice(): PartsChoice {
  return useSyncExternalStore(subscribe, readChoice, () => EMPTY);
}

/** 이 조각을 어느 디자인으로 그릴지 */
export function useSkin(id: UiPartId): Skin {
  const choice = usePartsChoice();
  const search = useSyncExternalStore(subscribe, readSearch, () => '');
  return resolveSkin(id, choice, search);
}

/** 이 기능을 켤지 */
export function useFlag(id: FeatureFlagId): boolean {
  return resolveFlag(id, usePartsChoice());
}
