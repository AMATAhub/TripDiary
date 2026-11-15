import { describe, expect, it } from 'vitest';
import { MemoryRepository } from '@/data/memoryRepository';
import { AppStore } from '@/data/store';
import { placeSchema, tripSchema } from '@/domain/types';
import { applyBackup, exportBackup, parseBackupText } from '@/features/backup';
import { applyLocalField, clearLocalField, droppedByLangChange, localEntries, originalOf } from '@/features/plan/localText';
import { makePlace, makeTrip } from '../helpers/factories';

const AT = '2026-11-15T12:00:00.000Z';

describe('Place.local 스키마', () => {
  it('local이 없는 예전 장소도 그대로 읽어요', () => {
    const place = placeSchema.parse({ id: 'p', name: '센소지', updatedAt: AT });
    expect(place.local).toBeUndefined();
    expect(place.address).toBeUndefined();
  });
  it('local을 받아요', () => {
    const place = placeSchema.parse({ id: 'p', name: '후시미 이나리 신사', updatedAt: AT, address: '교토시 후시미구', local: { lang: 'ja', name: '伏見稲荷大社', source: 'user', at: AT } });
    expect(place.local).toEqual({ lang: 'ja', name: '伏見稲荷大社', source: 'user', at: AT });
  });
  it('모양이 틀린 local(출처 없음·너무 긴 글)은 거절해요', () => {
    expect(placeSchema.safeParse({ id: 'p', name: 'x', updatedAt: AT, local: { lang: 'ja', name: 'x', at: AT } }).success).toBe(false);
    expect(placeSchema.safeParse({ id: 'p', name: 'x', updatedAt: AT, local: { lang: 'ja', name: 'あ'.repeat(201), source: 'user', at: AT } }).success).toBe(false);
  });
  it('local이 없는 예전 여행 기록(JSON)도 여행 검증을 통과해요', () => {
    const trip = makeTrip({ places: [makePlace('a')] });
    const reparsed = tripSchema.parse(JSON.parse(JSON.stringify(trip)));
    expect(reparsed.places[0]?.local).toBeUndefined();
  });
});

describe('번역 칸 저장·지우기', () => {
  it('원문은 건드리지 않고 한 칸씩 저장해요', () => {
    const a = applyLocalField(undefined, 'name', 'ja', ' 伏見稲荷大社 ', 'user', AT);
    expect(a).toEqual({ lang: 'ja', name: '伏見稲荷大社', source: 'user', at: AT });
    const b = applyLocalField(a, 'note', 'ja', '窓際の席をお願いします', 'user', AT);
    expect(b).toMatchObject({ name: '伏見稲荷大社', note: '窓際の席をお願いします', lang: 'ja' });
  });
  it('다른 언어로 저장하면 이전 번역을 버려요. 몇 칸이 사라지는지 미리 알 수 있어요', () => {
    const ja = applyLocalField(applyLocalField(undefined, 'name', 'ja', '名前', 'user', AT), 'note', 'ja', 'メモ', 'user', AT);
    expect(droppedByLangChange(ja, 'en', 'name')).toBe(1); // name은 덮어쓰고 note가 사라져요
    expect(droppedByLangChange(ja, 'ja', 'name')).toBe(0);
    const en = applyLocalField(ja, 'name', 'en', 'Name', 'user', AT);
    expect(en).toEqual({ lang: 'en', name: 'Name', source: 'user', at: AT });
  });
  it('기계 번역과 직접 넣은 글이 섞이면 user', () => {
    const machine = applyLocalField(undefined, 'name', 'ja', 'x', 'machine', AT);
    expect(machine.source).toBe('machine');
    expect(applyLocalField(machine, 'address', 'ja', 'y', 'machine', AT).source).toBe('machine');
    expect(applyLocalField(machine, 'address', 'ja', 'y', 'user', AT).source).toBe('user');
  });
  it('지우기: 남은 칸이 없으면 local 자체가 없어져요', () => {
    const both = applyLocalField(applyLocalField(undefined, 'name', 'ja', 'a', 'user', AT), 'note', 'ja', 'b', 'user', AT);
    const one = clearLocalField(both, 'name');
    expect(localEntries(one).map((e) => e.field)).toEqual(['note']);
    expect(clearLocalField(one, 'note')).toBeUndefined();
    expect(clearLocalField(undefined, 'name')).toBeUndefined();
  });
  it('원문 읽기', () => {
    const place = makePlace('p', { name: ' 센소지 ', note: '창가 자리', address: undefined });
    expect(originalOf(place, 'name')).toBe('센소지');
    expect(originalOf(place, 'address')).toBe('');
    expect(originalOf(place, 'note')).toBe('창가 자리');
  });
});

describe('백업을 거쳐도 local이 남아요', () => {
  it('내보내기 → 읽기 → 새 저장소에 적용', async () => {
    const local = { lang: 'ja', name: '伏見稲荷大社', address: '京都市伏見区', note: '窓際の席をお願いします', source: 'user' as const, at: AT };
    const trip = makeTrip({ id: 'trip_local', places: [makePlace('a', { name: '후시미 이나리 신사', address: '교토시 후시미구', local })] });
    const source = new AppStore(new MemoryRepository());
    await source.init();
    await source.importTrips([trip]);
    await source.flush();
    const text = await exportBackup(source.getState()).blob.text();
    const parsed = parseBackupText(text, 'backup.json');
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.trips[0]?.places[0]?.local).toEqual(local);
    expect(parsed.trips[0]?.places[0]?.address).toBe('교토시 후시미구');
    const target = new AppStore(new MemoryRepository());
    await target.init();
    const result = await applyBackup(target, parsed, 'replace');
    expect(result.ok).toBe(true);
    await target.flush();
    expect(target.getTrip('trip_local')?.places[0]?.local).toEqual(local);
  });
});
