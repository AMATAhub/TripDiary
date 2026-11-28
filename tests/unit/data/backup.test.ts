import { describe, expect, it } from 'vitest';
import { MemoryRepository } from '@/data/memoryRepository';
import { AppStore } from '@/data/store';
import { demoTrips, sampleKyotoTrip } from '@/data/seed';
import { backupSchema, type PhotoMeta, type Trip } from '@/domain/types';
import {
  BACKUP_MESSAGES,
  MAX_BACKUP_BYTES,
  applyBackup,
  downloadBlob,
  exportBackup,
  parseBackupFile,
  parseBackupText,
  safeFileName,
  sanitizeImageRef,
  sanitizeUrl,
} from '@/features/backup';

const TODAY = '2026-11-14';

async function freshStore(trips: Trip[] = [], photos: PhotoMeta[] = []): Promise<AppStore> {
  const store = new AppStore(new MemoryRepository());
  await store.init();
  if (trips.length > 0) await store.importTrips(trips, photos);
  return store;
}

function fileOf(content: string, name = 'backup.json'): File {
  return new File([content], name, { type: 'application/json' });
}

async function blobText(blob: Blob): Promise<string> {
  return blob.text();
}

function photoFor(trip: Trip, id = 'ph_1'): PhotoMeta {
  return { id, tripId: trip.id, fileName: 'a.jpg', linkSource: 'none', width: 10, height: 10, size: 100, hash: 'h', createdAt: '2026-11-14T00:00:00.000Z' };
}

describe('exportBackup', () => {
  it('writes the new format with trips, photo metadata and preferences, without samples', async () => {
    const trips = demoTrips(TODAY, 4);
    const store = await freshStore([...trips, sampleKyotoTrip(TODAY)], [photoFor(trips[0]!)]);
    const { blob, fileName, summary } = exportBackup(store.getState(), { now: new Date('2026-11-14T03:00:00Z') });
    expect(fileName).toMatch(/^ttotteona-backup-\d{4}-\d{2}-\d{2}\.json$/);
    expect(blob.type).toBe('application/json');
    const data = JSON.parse(await blobText(blob));
    expect(backupSchema.safeParse(data).success).toBe(true);
    expect(data.app).toBe('ttotteona');
    expect(data.trips).toHaveLength(trips.length);
    expect(data.photos).toHaveLength(1);
    expect(data.preferences).toBeDefined();
    expect(summary).toMatchObject({ trips: trips.length, photos: 1, photosIncluded: false, samplesExcluded: 1, overImportLimit: false });
    expect(summary.message).toContain('사진 파일은 들어가지 않으니');
    // 커버 이미지가 사라지지 않아요 (원본 B4)
    expect(data.trips.find((t: Trip) => t.id === trips[0]!.id).cover).toBe(trips[0]!.cover);
  });

  it('does not fail wholesale when one trip is broken (원본 B3)', async () => {
    const store = await freshStore(demoTrips(TODAY, 4));
    const state = store.getState();
    const broken = { ...state.trips[0]!, startDate: 'nope' } as Trip;
    const { blob, summary } = exportBackup({ ...state, trips: [broken, ...state.trips.slice(1)] });
    const data = JSON.parse(await blobText(blob));
    expect(data.trips).toHaveLength(state.trips.length - 1);
    expect(summary.excluded).toHaveLength(1);
    expect(summary.message).toContain('형식이 맞지 않는 여행 1개');
  });
});

describe('round trip', () => {
  it('export → parse → apply into a fresh MemoryRepository store', async () => {
    const source = await freshStore(demoTrips(TODAY, 4));
    const { blob, fileName } = exportBackup(source.getState());
    const parsed = await parseBackupFile(new File([blob], fileName));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.format).toBe('ttotteona-v2');
    expect(parsed.skipped).toEqual([]);
    expect(parsed.summary).toContain(`여행 ${source.getState().trips.length}개`);

    const target = await freshStore();
    const result = await applyBackup(target, parsed);
    expect(result).toMatchObject({ ok: true, added: source.getState().trips.length, renamed: 0 });
    const byId = (trips: Trip[]) => [...trips].sort((a, b) => a.id.localeCompare(b.id));
    expect(byId(target.getState().trips)).toEqual(byId(source.getState().trips));
  });

  it('append never overwrites: colliding ids get a new id and “ (가져옴)”', async () => {
    const trips = demoTrips(TODAY, 1);
    const store = await freshStore(trips);
    const changed = { ...trips[0]!, name: '고친 이름', rev: 99, updatedAt: '2030-01-01T00:00:00.000Z' };
    const parsed = parseBackupText(JSON.stringify({ app: 'ttotteona', schemaVersion: 2, exportedAt: '2026-11-14T00:00:00.000Z', trips: [changed] }));
    expect(parsed.ok).toBe(true);
    const result = await applyBackup(store, parsed);
    expect(result).toMatchObject({ added: 1, renamed: 1 });
    const all = store.getState().trips;
    expect(all).toHaveLength(2);
    expect(all.find((t) => t.id === trips[0]!.id)?.name).toBe(trips[0]!.name);
    expect(all.find((t) => t.id !== trips[0]!.id)?.name).toBe('고친 이름 (가져옴)');
    expect(result.message).toContain('기존 기록은 그대로예요');
  });

  it('skips identical trips and is idempotent against double clicks', async () => {
    const trips = demoTrips(TODAY, 4);
    const source = await freshStore(trips);
    const parsed = await parseBackupFile(fileOf(await blobText(exportBackup(source.getState()).blob)));
    const target = await freshStore();
    const [first, second] = await Promise.all([applyBackup(target, parsed), applyBackup(target, parsed)]);
    expect(second).toBe(first);
    expect(target.getState().trips).toHaveLength(trips.length);
    // 같은 파일을 다시 골라도 똑같은 여행은 건너뛰어요.
    const again = await applyBackup(target, await parseBackupFile(fileOf(await blobText(exportBackup(source.getState()).blob))));
    expect(again).toMatchObject({ added: 0, alreadyPresent: trips.length });
    expect(target.getState().trips).toHaveLength(trips.length);
  });

  it('replace overwrites same-id trips and restores preferences', async () => {
    const trips = demoTrips(TODAY, 1);
    const store = await freshStore(trips);
    const changed = { ...trips[0]!, name: '복원본', rev: 5, updatedAt: '2030-01-01T00:00:00.000Z' };
    const parsed = parseBackupText(JSON.stringify({ app: 'ttotteona', schemaVersion: 2, exportedAt: '2026-11-14T00:00:00.000Z', trips: [changed], preferences: { name: '민지' } }));
    const result = await applyBackup(store, parsed, 'replace');
    expect(result).toMatchObject({ ok: true, overwritten: 1, renamed: 0, preferencesRestored: true });
    expect(store.getState().trips).toHaveLength(1);
    expect(store.getState().trips[0]?.name).toBe('복원본');
    expect(store.getState().preferences.name).toBe('민지');
  });

  it('keeps photo metadata (marked fileMissing) and covers when the photo file is not on this device', async () => {
    const trip = { ...demoTrips(TODAY, 1)[0]!, cover: 'photo:ph_gone' };
    const parsed = parseBackupText(JSON.stringify({ app: 'ttotteona', schemaVersion: 2, exportedAt: '2026-11-14T00:00:00.000Z', trips: [trip], photos: [photoFor(trip, 'ph_gone')] }));
    const store = await freshStore();
    const result = await applyBackup(store, parsed);
    expect(result).toMatchObject({ added: 1, photosAdded: 1, photosWithoutFile: 1 });
    expect(result.message).toContain('사진 1장은 파일 없이 정보만 가져왔어요.');
    expect(store.getState().photos).toHaveLength(1);
    expect(store.getState().photos[0]).toMatchObject({ id: 'ph_gone', fileMissing: true });
  });

  it('refuses to apply a failed parse', async () => {
    const store = await freshStore();
    const result = await applyBackup(store, parseBackupText('nope'));
    expect(result.ok).toBe(false);
    expect(result.message).toBe(BACKUP_MESSAGES.notParsed);
  });
});

describe('parseBackupFile', () => {
  it('reads an original-format (ttotteona.travel-records) file', async () => {
    const legacy = {
      format: 'ttotteona.travel-records',
      version: 1,
      createdAt: '2026-11-14T03:00:00.000Z',
      photosIncluded: false,
      trips: [
        {
          id: 'c4c1d4c2-1111-4a4a-9b9b-222233334444', name: '부산 바다', cities: ['부산'], startDate: '2026-08-01', endDate: '2026-08-02', timezone: 'Asia/Seoul', status: 'completed',
          companion: '친구', mode: 'WALK', dayStart: '09:00', dayEnd: '18:00', pace: 'balanced',
          places: [{ id: 'p1', name: '해운대', city: '부산', country: '한국', lat: 35.1587, lng: 129.1604, timezone: 'Asia/Seoul', category: '자연', provider: 'manual', duration: 60, priority: 2 }],
          items: [{ id: 'i1', placeId: 'p1', date: '2026-08-01', time: '10:00', duration: 60, travelMinutes: 0, travelSource: 'none', locked: true, note: '', reason: '', order: 0 }],
          visits: [{ id: 'v1', name: '해운대 산책', date: '2026-08-01', time: '11:00', note: '파도', source: 'manual', placeId: 'p1' }],
          routes: [], dayNotes: { '2026-08-01': '바다 좋았다' },
        },
      ],
    };
    const parsed = await parseBackupFile(fileOf(JSON.stringify(legacy, null, 2), 'ttotteona-travel-records-2026-11-14.json'));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.format).toBe('ttotteona-legacy-v1');
    expect(parsed.counts).toEqual({ trips: 1, schedule: 1, visits: 1, notes: 1, photos: 0, photoFiles: 0 });
    expect(parsed.summary).toContain('이전 버전(또떠나)에서 만든 백업이에요.');
    expect(parsed.trips[0]?.schedule[0]?.fixed).toBe(true);
    const store = await freshStore();
    expect((await applyBackup(store, parsed)).added).toBe(1);
  });

  it('rejects an original-format file with another version', async () => {
    const parsed = await parseBackupFile(fileOf(JSON.stringify({ format: 'ttotteona.travel-records', version: 2, trips: [] })));
    expect(parsed).toMatchObject({ ok: false, kind: 'unsupported-version' });
  });

  it('reports broken JSON', async () => {
    const parsed = await parseBackupFile(fileOf('{"app": "ttotteona", trips: ['));
    expect(parsed).toMatchObject({ ok: false, kind: 'invalid-json', message: BACKUP_MESSAGES.invalidJson, fileName: 'backup.json' });
  });

  it('reports another app’s JSON', async () => {
    for (const content of ['{"version":1,"items":[]}', '[1,2,3]', '"text"', '{"app":"other","schemaVersion":2,"trips":[]}']) {
      const parsed = await parseBackupFile(fileOf(content));
      expect(parsed).toMatchObject({ ok: false, kind: 'other-app', message: BACKUP_MESSAGES.otherApp });
    }
  });

  it('rejects files over 8MB before reading them', async () => {
    const big = new File([new Uint8Array(MAX_BACKUP_BYTES + 1)], 'big.json');
    const parsed = await parseBackupFile(big);
    expect(parsed).toMatchObject({ ok: false, kind: 'too-large', message: BACKUP_MESSAGES.tooLarge });
    expect(parseBackupText('x'.repeat(MAX_BACKUP_BYTES + 1))).toMatchObject({ ok: false, kind: 'too-large' });
  });

  it('rejects a newer schema version and empty files', () => {
    expect(parseBackupText(JSON.stringify({ app: 'ttotteona', schemaVersion: 99, trips: [] }))).toMatchObject({ ok: false, kind: 'unsupported-version' });
    expect(parseBackupText(JSON.stringify({ app: 'ttotteona', schemaVersion: 2, trips: [] }))).toMatchObject({ ok: false, kind: 'empty', message: BACKUP_MESSAGES.empty });
  });

  it('keeps valid trips when one trip is invalid, with per-item reasons', async () => {
    const [a, b] = demoTrips(TODAY, 4);
    const badPlaceTrip = { ...b!, places: [...b!.places, { id: 'x', name: '' }] };
    const content = JSON.stringify({
      app: 'ttotteona',
      schemaVersion: 2,
      exportedAt: '2026-11-14T00:00:00.000Z',
      trips: [a, { id: 'broken', name: '깨진 여행', startDate: 'no' }, badPlaceTrip, a],
    });
    const parsed = await parseBackupFile(fileOf(content));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.trips.map((t) => t.id)).toEqual([a!.id, b!.id]);
    expect(parsed.trips[1]?.places).toHaveLength(b!.places.length);
    expect(parsed.skipped.map((s) => s.what)).toEqual([
      expect.stringContaining('깨진 여행'),
      expect.stringContaining('장소 '),
      expect.stringContaining(a!.name),
    ]);
    expect(parsed.summary).toContain('읽지 못한 항목 3개는 빼고 가져와요.');
  });

  it('never trusts image refs, links or dangling references in the file', () => {
    const [trip] = demoTrips(TODAY, 1);
    const evil = {
      ...trip!,
      cover: 'asset:https://evil.example/x.png',
      places: trip!.places.map((place, i) => (i === 0 ? { ...place, image: 'javascript:alert(1)', url: 'javascript:alert(1)' } : place)),
      schedule: [...trip!.schedule, { ...trip!.schedule[0]!, id: 'dangling', placeId: 'nowhere' }],
    };
    const text = JSON.stringify({ app: 'ttotteona', schemaVersion: 2, exportedAt: '2026-11-14T00:00:00.000Z', trips: [evil] }).replace('"app":', '"__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}},"app":');
    const parsed = parseBackupText(text);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const out = parsed.trips[0]!;
    expect(out.cover).toBeUndefined();
    expect(out.places[0]?.image).toBeUndefined();
    expect(out.places[0]?.url).toBeUndefined();
    expect(out.schedule.some((s) => s.id === 'dangling')).toBe(false);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect((out as unknown as Record<string, unknown>).polluted).toBeUndefined();
  });
});

describe('helpers', () => {
  it('sanitizeImageRef / sanitizeUrl', () => {
    expect(sanitizeImageRef('asset:/img/kyoto-a.webp')).toBe('asset:/img/kyoto-a.webp');
    expect(sanitizeImageRef('asset:/img/../../etc')).toBeUndefined();
    expect(sanitizeImageRef('photo:ph_1')).toBe('photo:ph_1');
    expect(sanitizeImageRef('art:seed')).toBe('art:seed');
    expect(sanitizeImageRef('https://x.example/a.png')).toBeUndefined();
    expect(sanitizeUrl('https://example.com')).toBe('https://example.com');
    expect(sanitizeUrl('javascript:alert(1)')).toBeUndefined();
  });

  it('downloadBlob clicks a temporary link and cleans it up', () => {
    const created: string[] = [];
    const originalCreate = URL.createObjectURL;
    const originalRevoke = URL.revokeObjectURL;
    URL.createObjectURL = () => {
      created.push('blob:x');
      return 'blob:x';
    };
    URL.revokeObjectURL = () => undefined;
    let clicked: HTMLAnchorElement | null = null;
    const originalClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function click(this: HTMLAnchorElement) {
      clicked = document.querySelector('a');
    };
    try {
      downloadBlob(new Blob(['{}']), '../evil<name>.json');
      expect(created).toHaveLength(1);
      expect(clicked).not.toBeNull();
      expect(clicked!.download).toBe('evilname.json');
      expect(document.querySelectorAll('a').length).toBe(0);
    } finally {
      URL.createObjectURL = originalCreate;
      URL.revokeObjectURL = originalRevoke;
      HTMLAnchorElement.prototype.click = originalClick;
    }
    expect(safeFileName('')).toBe('ttotteona-backup.json');
  });
});
