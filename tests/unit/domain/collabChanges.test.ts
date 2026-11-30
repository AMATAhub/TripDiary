/**
 * 같이 편집의 작은 규칙 (후속): 사본 이름, 닉네임 검사, "최근 변경: {닉네임} · n분 전".
 */
import { describe, expect, it } from 'vitest';
import { COPY_SUFFIX, NICKNAME_MAX, agoLabel, cleanNickname, detachedCopyName, recentChange } from '@/domain/collab';
import { LIMITS, expenseSchema, packingItemSchema, tripSchema } from '@/domain/types';
import { makePlace, makeTrip } from '../helpers/factories';

const ME = '11111111-2222-4333-8444-555555555555';
const MINJI = 'aaaaaaaa-0000-4000-8000-000000000001';
const GONE = 'bbbbbbbb-0000-4000-8000-000000000002';
const NOW = new Date('2026-11-30T06:00:00.000Z'); // 서울 15:00

describe('detachedCopyName', () => {
  it('이름 뒤에 " (내 사본)"을 붙여요', () => {
    expect(detachedCopyName('교토 가을 산책')).toBe('교토 가을 산책 (내 사본)');
    expect(detachedCopyName('  교토  ')).toBe('교토 (내 사본)');
  });

  it('이미 사본 이름이면 한 번 더 붙이지 않아요', () => {
    expect(detachedCopyName('교토 (내 사본)')).toBe('교토 (내 사본)');
    expect(detachedCopyName(detachedCopyName('교토'))).toBe('교토 (내 사본)');
  });

  it('최대 길이(60)를 넘으면 원래 이름을 줄이고, 줄인 끝의 공백은 지워요', () => {
    const long = '가'.repeat(LIMITS.tripName);
    const name = detachedCopyName(long);
    expect(name.length).toBe(LIMITS.tripName);
    expect(name).toBe(`${'가'.repeat(LIMITS.tripName - COPY_SUFFIX.length)}${COPY_SUFFIX}`);
    const spaced = `${'나'.repeat(LIMITS.tripName - COPY_SUFFIX.length - 1)} 다다다`;
    expect(detachedCopyName(spaced)).toBe(`${'나'.repeat(LIMITS.tripName - COPY_SUFFIX.length - 1)}${COPY_SUFFIX}`);
  });

  it('이모지(두 칸 글자)를 반으로 자르지 않아요', () => {
    const name = detachedCopyName('🍁'.repeat(40)); // UTF-16 80칸
    expect(name.length).toBeLessThanOrEqual(LIMITS.tripName);
    expect(name.endsWith(COPY_SUFFIX)).toBe(true);
    expect(name).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/); // 짝 잃은 앞 반쪽 없음
  });

  it('여러 이름에서: 늘 여행 스키마를 통과하고, " (내 사본)"으로 끝나고, 두 번 해도 같아요', () => {
    const parts = ['교토', ' ', '🍁', 'Paris', '(내 사본)', 'a', '가나다라마바사', '  '];
    let seed = 7;
    const next = () => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31;
      return seed;
    };
    for (let round = 0; round < 300; round += 1) {
      let raw = '';
      const count = 1 + (next() % 20);
      for (let index = 0; index < count; index += 1) raw += parts[next() % parts.length];
      if (!raw.trim()) raw = '여행';
      const name = detachedCopyName(raw.slice(0, LIMITS.tripName));
      expect(name.length).toBeLessThanOrEqual(LIMITS.tripName);
      expect(name.endsWith(COPY_SUFFIX)).toBe(true);
      expect(detachedCopyName(name)).toBe(name);
      expect(tripSchema.safeParse(makeTrip({ name })).success).toBe(true);
    }
  });
});

describe('cleanNickname', () => {
  it('앞뒤 공백을 빼고 1~20자만 받아요 (글자 수 기준)', () => {
    expect(cleanNickname('  민지 ')).toBe('민지');
    expect(cleanNickname('')).toBeNull();
    expect(cleanNickname('   ')).toBeNull();
    expect(cleanNickname('가'.repeat(NICKNAME_MAX))).toBe('가'.repeat(NICKNAME_MAX));
    expect(cleanNickname('가'.repeat(NICKNAME_MAX + 1))).toBeNull();
    expect(cleanNickname('😀'.repeat(NICKNAME_MAX))).toBe('😀'.repeat(NICKNAME_MAX)); // UTF-16로는 40칸이지만 20글자
  });

  it('보이지 않는 제어 문자가 있으면 받지 않아요', () => {
    expect(cleanNickname('민\u0000지')).toBeNull();
    expect(cleanNickname('민‮지')).toBeNull();
  });
});

describe('agoLabel', () => {
  it('1분 안 방금 · 1시간 안 n분 전 · 24시간 안 n시간 전 · 그 뒤 날짜', () => {
    expect(agoLabel('2026-11-30T05:59:30.000Z', NOW, 'Asia/Seoul')).toBe('방금');
    expect(agoLabel('2026-11-30T05:59:00.000Z', NOW, 'Asia/Seoul')).toBe('1분 전');
    expect(agoLabel('2026-11-30T05:01:00.000Z', NOW, 'Asia/Seoul')).toBe('59분 전');
    expect(agoLabel('2026-11-30T05:00:00.000Z', NOW, 'Asia/Seoul')).toBe('1시간 전');
    expect(agoLabel('2026-11-29T06:00:01.000Z', NOW, 'Asia/Seoul')).toBe('23시간 전');
    expect(agoLabel('2026-11-29T06:00:00.000Z', NOW, 'Asia/Seoul')).toBe('11월 29일');
  });

  it('날짜는 준 시간대 기준이에요 (기기 시간대와 상관없어요)', () => {
    const at = '2026-11-27T20:00:00.000Z';
    expect(agoLabel(at, NOW, 'Asia/Seoul')).toBe('11월 28일');
    expect(agoLabel(at, NOW, 'America/New_York')).toBe('11월 27일');
  });

  it('미래 시각(기기 시계 차이)은 방금, 읽을 수 없는 값은 빈 글자예요', () => {
    expect(agoLabel('2026-11-30T07:00:00.000Z', NOW, 'Asia/Seoul')).toBe('방금');
    expect(agoLabel('어제', NOW, 'Asia/Seoul')).toBe('');
  });
});

describe('recentChange', () => {
  const members = [
    { userId: ME, nickname: '나의 닉네임', isMe: true },
    { userId: MINJI, nickname: '민지', isMe: false },
  ];
  const exp = (id: string, at: string, by?: string) =>
    expenseSchema.parse({ id, title: id, amount: 1, currency: 'KRW', category: '식사', date: '2026-11-21', createdAt: at, updatedAt: at, ...(by ? { updatedBy: by } : {}) });

  it('모든 항목 중 가장 늦게 고친 것의 사람과 시각이에요', () => {
    const trip = makeTrip({
      places: [makePlace('p1', { updatedAt: '2026-11-30T05:00:00.000Z', updatedBy: ME })],
      expenses: [exp('e1', '2026-11-30T05:50:00.000Z', MINJI), exp('e2', '2026-11-30T05:55:00.000Z')], // e2는 고친 사람이 없어 빠져요
      packing: [packingItemSchema.parse({ id: 'k1', text: '여권', updatedAt: '2026-11-30T05:40:00.000Z', updatedBy: ME })],
    });
    expect(recentChange(trip, members, NOW, { timeZone: 'Asia/Seoul' })).toEqual({ userId: MINJI, nickname: '민지', at: '2026-11-30T05:50:00.000Z', isMe: false, former: false, when: '10분 전' });
  });

  it('내가 마지막이면 "나"예요 (members의 isMe 또는 options.me)', () => {
    const trip = makeTrip({ places: [makePlace('p1', { updatedAt: '2026-11-30T05:59:50.000Z', updatedBy: ME.toUpperCase() })] });
    expect(recentChange(trip, members, NOW)).toMatchObject({ nickname: '나', isMe: true, when: '방금' });
    expect(recentChange(trip, [], NOW, { me: ME })).toMatchObject({ nickname: '나', isMe: true, former: false });
  });

  it('멤버 목록에 없는 사람은 "전 멤버", 목록을 아직 모르면 "멤버"예요', () => {
    const trip = makeTrip({ places: [makePlace('p1', { updatedAt: '2026-11-30T03:00:00.000Z', updatedBy: GONE })] });
    expect(recentChange(trip, members, NOW)).toMatchObject({ nickname: '전 멤버', former: true, when: '3시간 전' });
    expect(recentChange(trip, [], NOW)).toMatchObject({ nickname: '멤버', former: false });
  });

  it('고친 사람이 있는 항목이 없으면 null (여행 정보는 셈하지 않아요)', () => {
    expect(recentChange(makeTrip({ places: [makePlace('p1')] }), members, NOW)).toBeNull();
  });

  it('날짜 기본 시간대는 여행 시간대예요', () => {
    const trip = makeTrip({ timezone: 'Asia/Tokyo', places: [makePlace('p1', { updatedAt: '2026-11-20T16:00:00.000Z', updatedBy: MINJI })] });
    expect(recentChange(trip, members, NOW)?.when).toBe('11월 21일');
  });
});
