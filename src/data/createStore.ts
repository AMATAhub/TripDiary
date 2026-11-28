import { dateInTimeZone, deviceTimeZone } from '@/domain/date';
import { getNow } from '@/platform/clock';
import { IdbRepository } from './idbRepository';
import { WriteJournal } from './journal';
import { MemoryRepository } from './memoryRepository';
import { sampleKyotoTrip } from './seed';
import { AppStore, FIRST_RUN_KEY } from './store';

/** 원본 앱이 남긴 저장 범위 키의 앞부분 (정확한 검사는 migrations/legacyLocalStorage의 정규식이 해요). */
const LEGACY_KEY_PREFIX = 'ttotteona:v1:';

/**
 * 원본 앱 기록이 있을 수 있는지 localStorage 키만 빠르게 봐요.
 * 없으면 옮기기 코드(원본 스키마 변환 포함)를 아예 불러오지 않아요 — 첫 화면 JS를 줄여요.
 * 읽을 수 없으면 true(옮기기 쪽이 자세히 판단해요).
 */
export function mayHaveLegacyData(storage: Pick<Storage, 'length' | 'key'> | null = defaultLocalStorage()): boolean {
  if (!storage) return false;
  try {
    for (let index = 0; index < storage.length; index += 1) {
      if (storage.key(index)?.startsWith(LEGACY_KEY_PREFIX)) return true;
    }
    return false;
  } catch {
    return true;
  }
}

function defaultLocalStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * 앱이 쓰는 store 하나를 만들어요.
 * - IndexedDB를 못 쓰면 메모리 저장소로 바꾸고 화면에 알려요.
 * - 닫기 직전 변경 기록(localStorage, ./journal.ts)을 붙여요. 지난번에 저장하지 못한 변경은 init()이 첫 화면 전에 넣어요.
 * - 처음 열었을 때만 체험용 샘플 여행(교토)을 하나 넣어요. 샘플은 통계·지도·공유에서 빠져요.
 * - 원본 기록 옮기기 코드는 원본 기록이 있을 때만 따로 불러와요(초기 번들에서 빠져요).
 *   샘플 여행(seed)은 작고 첫 실행의 첫 화면에 바로 필요해서 그대로 묶어 둬요(따로 받으면 왕복 한 번이 더 생겨요).
 */
export async function createAppStore(): Promise<AppStore> {
  const store = new AppStore(new IdbRepository(), { journal: new WriteJournal() });
  await store.init();
  if (store.getState().status === 'error') {
    await store.swapRepository(new MemoryRepository());
  }
  // 원본 앱(localStorage·keyval-store)이 남긴 기록을 새 저장소로 옮겨요. 원본은 지우지 않아요.
  let legacyHadEmptyJournal = false;
  if (mayHaveLegacyData()) {
    const { migrateLegacyData } = await import('./migrations/legacyLocalStorage');
    const legacy = await migrateLegacyData(store);
    legacyHadEmptyJournal = legacy.legacyHadEmptyJournal;
    if (legacy.message) {
      store.startupNotices.push({ kind: legacy.status === 'failed' || legacy.status === 'partial' ? 'save-failed' : 'synced-from-tab', message: legacy.message });
    }
  }
  try {
    const repo = store.repository;
    const done = await repo.getMeta<boolean>(FIRST_RUN_KEY);
    if (!done) {
      // 원본에서 "빈 여행장으로 시작"을 골랐던 사람에게는 샘플을 넣지 않아요.
      if (store.getState().trips.length === 0 && !legacyHadEmptyJournal) {
        const today = dateInTimeZone(getNow(), deviceTimeZone());
        await store.importTrips([sampleKyotoTrip(today)]);
      }
      await repo.setMeta(FIRST_RUN_KEY, true);
    }
  } catch (error) {
    console.warn('[store] first-run seed skipped', error);
  }
  return store;
}
