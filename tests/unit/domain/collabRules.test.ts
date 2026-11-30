/**
 * 같이 편집의 작은 규칙: 멤버 색(늘 같은 색), 편집 칸 경로, 초대 값 검사, 항목 고침 표시(updatedBy·준비물 시각).
 */
import { describe, expect, it } from 'vitest';
import { PRESENCE_COLORS, cleanField, fieldPath, isInviteToken, joinUrl, normalizeInviteEmail, presenceColor, tripTopic } from '@/domain/collab';
import { stampItemEdits } from '@/domain/itemStamps';
import { expenseSchema, packingItemSchema } from '@/domain/types';
import { makePlace, makeTrip } from '../helpers/factories';

const T0 = '2026-11-01T00:00:00.000Z';
const NOW = '2026-11-30T00:00:00.000Z';
const ME = '11111111-2222-4333-8444-555555555555';

describe('presenceColor', () => {
  it('같은 id는 늘 같은 색이고(대소문자 무시) 토큰 이름이에요', () => {
    const ids = Array.from({ length: 200 }, (_, index) => `${index.toString(16).padStart(8, '0')}-0000-4000-8000-000000000000`);
    for (const id of ids) {
      expect(presenceColor(id)).toBe(presenceColor(id));
      expect(presenceColor(id.toUpperCase())).toBe(presenceColor(id));
      expect(PRESENCE_COLORS).toContain(presenceColor(id));
    }
    // 여러 사람이면 팔레트 전체를 고루 써요
    expect(new Set(ids.map(presenceColor)).size).toBe(PRESENCE_COLORS.length);
  });

  it('값이 고정돼 있어요 (기기·버전이 달라도 같은 사람은 같은 색)', () => {
    expect(presenceColor(ME)).toBe(presenceColor('11111111-2222-4333-8444-555555555555'));
    expect([presenceColor('a'), presenceColor('b'), presenceColor('')]).toEqual(['--presence-5', '--presence-2', '--presence-2']);
  });
});

describe('편집 칸 경로·초대 값', () => {
  it('fieldPath는 README §8-5 모양', () => {
    expect(fieldPath('trip', 'name')).toBe('trip.name');
    expect(fieldPath('places', 'p1', 'name')).toBe('places.p1.name');
    expect(fieldPath('expenses', 'e1', 'amount')).toBe('expenses.e1.amount');
    expect(fieldPath('packing', 'k1')).toBe('packing.k1');
  });

  it('남이 보낸 칸 경로는 문자열·길이·제어 문자를 확인해요', () => {
    expect(cleanField(' trip.name ')).toBe('trip.name');
    expect(cleanField(42)).toBeNull();
    expect(cleanField('')).toBeNull();
    expect(cleanField('a'.repeat(201))).toBeNull();
    expect(cleanField('trip‮name')).toBeNull();
  });

  it('토큰·이메일·주소·채널 이름', () => {
    expect(isInviteToken('0123456789abcdef'.repeat(4))).toBe(true);
    expect(isInviteToken('0123456789ABCDEF'.repeat(4))).toBe(false);
    expect(normalizeInviteEmail('  A@B.Co ')).toBe('a@b.co');
    expect(normalizeInviteEmail('a@b')).toBeNull();
    expect(joinUrl('https://example.app/', 'tok')).toBe('https://example.app/join/tok');
    expect(tripTopic(ME.toUpperCase(), 'trip:x')).toBe(`trip:${ME}:trip:x`);
  });
});

describe('stampItemEdits — 바뀐 항목에 누가·언제', () => {
  const expense = expenseSchema.parse({ id: 'e1', amount: 1000, currency: 'KRW', date: '2026-11-20', createdAt: T0, updatedAt: T0 });
  const packing = packingItemSchema.parse({ id: 'k1', text: '여권' });
  const before = makeTrip({ places: [makePlace('p1'), makePlace('p2')], expenses: [expense], packing: [packing] });

  it('준비물을 체크하면 시각을 올리고, 로그인했으면 updatedBy를 남겨요 — 안 바뀐 항목은 그대로', () => {
    const after = { ...before, packing: [{ ...packing, done: true }, { id: 'k2', text: '충전기', done: false }] };
    const out = stampItemEdits(before, after, NOW, ME);
    expect(out.packing).toEqual([
      { id: 'k1', text: '여권', done: true, updatedAt: NOW, updatedBy: ME },
      { id: 'k2', text: '충전기', done: false, updatedAt: NOW, updatedBy: ME },
    ]);
    expect(out.places).toBe(after.places);
    expect(out.expenses).toBe(after.expenses);
  });

  it('경비 시각을 화면이 그대로 두면 올리고, 화면이 올렸으면 그대로 둬요', () => {
    const same = stampItemEdits(before, { ...before, expenses: [{ ...expense, amount: 2000 }] }, NOW, null);
    expect(same.expenses?.[0]).toMatchObject({ amount: 2000, updatedAt: NOW });
    expect(same.expenses?.[0]).not.toHaveProperty('updatedBy');
    const set = stampItemEdits(before, { ...before, expenses: [{ ...expense, amount: 3000, updatedAt: '2026-11-29T00:00:00.000Z' }] }, NOW, null);
    expect(set.expenses?.[0]?.updatedAt).toBe('2026-11-29T00:00:00.000Z');
  });

  it('시계가 뒤로 가 있어도 시각은 이전보다 나중이에요', () => {
    const late = packingItemSchema.parse({ id: 'k1', text: '여권', updatedAt: '2027-01-01T00:00:00.000Z' });
    const trip = makeTrip({ packing: [late] });
    const out = stampItemEdits(trip, { ...trip, packing: [{ ...late, done: true }] }, NOW, null);
    expect(out.packing?.[0]?.updatedAt).toBe('2027-01-01T00:00:00.001Z');
  });

  it('장소·일정 등은 시각을 건드리지 않고 updatedBy만 (로그인했을 때)', () => {
    const renamed = { ...before, places: [{ ...before.places[0]!, name: '새 이름', updatedAt: NOW }, before.places[1]!] };
    const out = stampItemEdits(before, renamed, NOW, ME);
    expect(out.places[0]).toMatchObject({ name: '새 이름', updatedAt: NOW, updatedBy: ME });
    expect(out.places[1]).toBe(before.places[1]);
    expect(stampItemEdits(before, renamed, NOW, null).places[0]).not.toHaveProperty('updatedBy');
  });

  it('내용이 같은 새 객체·새 여행(이전 모습 없음)은 고치지 않아요', () => {
    const copy = structuredClone(before);
    expect(stampItemEdits(before, copy, NOW, ME)).toBe(copy);
    expect(stampItemEdits(undefined, before, NOW, ME)).toBe(before);
  });
});
