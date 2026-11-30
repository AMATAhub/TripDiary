/**
 * 2회차 새 필드가 백업 내보내기 → 파일 읽기 → 적용을 그대로 통과하는지.
 * (삭제 표식, 공유에서 빼기, 직접 정한 시각, 방문↔계획 연결, 사진 메모·근거, 사진 연결 기준, 알림 읽음)
 */
import { Blob as NodeBlob } from 'node:buffer';
import { describe, expect, it } from 'vitest';
import { MemoryRepository } from '@/data/memoryRepository';
import { AppStore } from '@/data/store';
import { type Trip, visitSchema } from '@/domain/types';
import { applyBackup, exportBackup, parseBackupText } from '@/features/backup';
import { makeItem, makePhoto, makePlace, makeTrip } from '../helpers/factories';

const STAMP = '2026-01-01T00:00:00.000Z';

function richTrip(): Trip {
  return makeTrip({
    id: 'trip_rich',
    places: [makePlace('a', { name: '공개 장소' }), makePlace('home', { name: '이모 댁', shareExclude: true })],
    schedule: [makeItem('s1', 'a', '2026-11-20', '09:00', '10:00', { timeSource: 'user' }), makeItem('s2', 'home', '2026-11-20', '12:00', '13:00')],
    visits: [visitSchema.parse({ id: 'v1', date: '2026-11-20', title: '다녀옴', placeId: 'a', scheduleItemId: 's1', updatedAt: STAMP })],
    deleted: { places: { gone: '2026-11-10T00:00:00.000Z' }, schedule: { 'old-item': '2026-11-10T00:00:00.000Z' }, visits: {}, notes: { '2026-11-21': '2026-11-11T00:00:00.000Z' }, expenses: {}, packing: {} },
  });
}

const blobs = () => ({ full: new NodeBlob(['f'], { type: 'image/jpeg' }) as unknown as Blob, thumb: new NodeBlob(['t'], { type: 'image/jpeg' }) as unknown as Blob });

async function sourceStore(): Promise<AppStore> {
  const store = new AppStore(new MemoryRepository());
  await store.init();
  await store.importTrips([richTrip()]);
  await store.addPhoto(makePhoto('ph1', 'trip_rich', { note: '노을이 예뻤어요', evidence: ['사진 위치가 공개 장소에서 150m 안이에요.'], placeId: 'a', linkSource: 'gps' }), blobs());
  store.updatePreferences((p) => ({ ...p, photoMatch: { distanceM: 400, minutes: 30 }, notifications: { ...p.notifications, readIds: ['departure:trip_rich:7'] } }));
  await store.flush();
  return store;
}

describe('backup round trip of the new fields', () => {
  it('exports every new field and reads it back from the file', async () => {
    const source = await sourceStore();
    const { blob } = exportBackup(source.getState());
    const text = await blob.text();
    const parsed = parseBackupText(text, 'backup.json');
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.skipped).toEqual([]);
    const trip = parsed.trips[0] as Trip;
    expect(trip.deleted).toEqual(richTrip().deleted);
    expect(trip.places.find((p) => p.id === 'home')?.shareExclude).toBe(true);
    expect(trip.schedule.find((s) => s.id === 's1')?.timeSource).toBe('user');
    expect(trip.visits[0]?.scheduleItemId).toBe('s1');
    expect(parsed.photos[0]).toMatchObject({ id: 'ph1', note: '노을이 예뻤어요', evidence: ['사진 위치가 공개 장소에서 150m 안이에요.'] });
    expect(parsed.preferences?.photoMatch).toEqual({ distanceM: 400, minutes: 30 });
    expect(parsed.preferences?.notifications.readIds).toEqual(['departure:trip_rich:7']);
  });

  it('restores trips and preferences into a fresh store (replace), field for field', async () => {
    const source = await sourceStore();
    const parsed = parseBackupText(await exportBackup(source.getState()).blob.text(), 'backup.json');
    const target = new AppStore(new MemoryRepository());
    await target.init();
    const result = await applyBackup(target, parsed, 'replace');
    expect(result.ok).toBe(true);
    expect(target.getTrip('trip_rich')).toEqual(source.getTrip('trip_rich'));
    expect(target.getState().preferences.photoMatch).toEqual({ distanceM: 400, minutes: 30 });
    expect(target.getState().preferences.notifications.readIds).toEqual(['departure:trip_rich:7']);
  });

  it('photo metadata with note comes back on a device that still has the photo file', async () => {
    const source = await sourceStore();
    const parsed = parseBackupText(await exportBackup(source.getState()).blob.text(), 'backup.json');
    // 같은 기기: 사진 파일은 있는데 사진 정보만 잃어버린 상태 (파일만 남은 저장소)
    const orphanBlobRepo = new (class extends MemoryRepository {
      override async getPhotoBlob(id: string, variant: 'full' | 'thumb') {
        return id === 'ph1' ? blobs()[variant] : super.getPhotoBlob(id, variant);
      }
    })();
    const target = new AppStore(orphanBlobRepo);
    await target.init();
    const result = await applyBackup(target, parsed, 'replace');
    expect(result.photosAdded).toBe(1);
    expect(target.getState().photos[0]).toMatchObject({ note: '노을이 예뻤어요', evidence: ['사진 위치가 공개 장소에서 150m 안이에요.'] });
  });

  it('a backup with a broken tombstone field still imports the trip (표식만 버려요)', async () => {
    const source = await sourceStore();
    const json = JSON.parse(await exportBackup(source.getState()).blob.text()) as { trips: Record<string, unknown>[] };
    json.trips[0]!.deleted = { places: { a: 12345 } };
    const parsed = parseBackupText(JSON.stringify(json), 'backup.json');
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.trips[0]?.id).toBe('trip_rich');
    expect(parsed.trips[0]?.deleted).toBeUndefined();
  });

  it('a v2 backup made before these fields existed still imports with defaults', () => {
    const old = {
      app: 'ttotteona',
      schemaVersion: 2,
      exportedAt: STAMP,
      trips: [{ id: 'old', name: '옛 여행', destinations: [{ city: '교토' }], startDate: '2026-11-20', endDate: '2026-11-21', timezone: 'Asia/Tokyo', places: [{ id: 'p', name: '장소', updatedAt: STAMP }], createdAt: STAMP, updatedAt: STAMP }],
      photos: [{ id: 'ph', tripId: 'old', fileName: 'a.jpg', createdAt: STAMP }],
      preferences: { name: '지우', notifications: { enabled: true } },
    };
    const parsed = parseBackupText(JSON.stringify(old), 'old.json');
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.trips[0]?.deleted).toBeUndefined();
    expect(parsed.trips[0]?.places[0]?.shareExclude).toBeUndefined();
    expect(parsed.photos[0]?.note).toBeUndefined();
    expect(parsed.preferences?.photoMatch).toEqual({ distanceM: 150, minutes: 90 });
    expect(parsed.preferences?.notifications.readIds).toEqual([]);
  });
});
