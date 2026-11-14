import { dateInTimeZone, deviceTimeZone } from '@/domain/date';
import { getNow } from '@/platform/clock';
import { IdbRepository } from './idbRepository';
import { MemoryRepository } from './memoryRepository';
import { migrateLegacyData } from './migrations/legacyLocalStorage';
import { sampleKyotoTrip } from './seed';
import { AppStore, FIRST_RUN_KEY } from './store';

/**
 * 앱이 쓰는 store 하나를 만들어요.
 * - IndexedDB를 못 쓰면 메모리 저장소로 바꾸고 화면에 알려요.
 * - 처음 열었을 때만 체험용 샘플 여행(교토)을 하나 넣어요. 샘플은 통계·지도·공유에서 빠져요.
 */
export async function createAppStore(): Promise<AppStore> {
  const store = new AppStore(new IdbRepository());
  await store.init();
  if (store.getState().status === 'error') {
    await store.swapRepository(new MemoryRepository());
  }
  // 원본 앱(localStorage·keyval-store)이 남긴 기록을 새 저장소로 옮겨요. 원본은 지우지 않아요.
  const legacy = await migrateLegacyData(store);
  if (legacy.message) {
    store.startupNotices.push({ kind: legacy.status === 'failed' || legacy.status === 'partial' ? 'save-failed' : 'synced-from-tab', message: legacy.message });
  }
  try {
    const repo = store.repository;
    const done = await repo.getMeta<boolean>(FIRST_RUN_KEY);
    if (!done) {
      // 원본에서 "빈 여행장으로 시작"을 골랐던 사람에게는 샘플을 넣지 않아요.
      if (store.getState().trips.length === 0 && !legacy.legacyHadEmptyJournal) {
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
