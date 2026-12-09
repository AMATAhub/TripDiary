import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { flightEntries } from '@/domain/dayPlan';
import { tripSchema } from '@/domain/types';
import { applyFlightLegs, datesFromFlights, parsePendingFlights, withPendingFlights } from '@/features/trip-editor/FlightRow';
import { PhotoPrivacyNote } from '@/features/photoflow/PhotoPrivacyNote';

const STAMP = '2026-12-09T00:00:00.000Z';
const out = { number: '7C1301', from: '인천', to: '후쿠오카', depDate: '2026-12-14', depTime: '08:00', arrDate: '2026-12-14', arrTime: '10:10' };
const back = { number: '', from: '후쿠오카', to: '인천', depDate: '2026-12-17', depTime: '18:00', arrDate: '2026-12-17', arrTime: '20:00' };
const trip = tripSchema.parse({ id: 'tr1', name: '후쿠오카', destinations: [{ city: '후쿠오카', country: '일본' }], startDate: '2026-12-14', endDate: '2026-12-17', timezone: 'Asia/Tokyo', createdAt: STAMP, updatedAt: STAMP });

describe('여행 만들기 항공편 한 줄', () => {
  it('팝업에서 저장한 편을 넣고, 고친 편은 바꾸고, 비운 편은 빼요', () => {
    const first = applyFlightLegs([], [{ label: '가는 편', input: out }, { label: '오는 편', input: back }], STAMP);
    expect(first).toHaveLength(2);
    const outId = first.find((place) => place.name.includes('7C1301'))!.id;
    const next = applyFlightLegs(first, [{ label: '가는 편', input: null, replaceId: outId }], STAMP);
    expect(next.map((place) => place.name)).toEqual(['✈ 후쿠오카 → 인천']);
  });

  it('기간을 안 골랐으면 가는 편·오는 편 출발 날짜로 기간을 짐작해요 (한 편만 있으면 짐작하지 않아요)', () => {
    const range = { startDate: '2026-12-09', endDate: '2027-04-07' };
    const both = applyFlightLegs([], [{ label: '가는 편', input: out }, { label: '오는 편', input: back }], STAMP);
    expect(datesFromFlights(both, range)).toEqual({ start: '2026-12-14', end: '2026-12-17' });
    expect(datesFromFlights([flightEntries(out, STAMP).place], range)).toBeNull();
  });

  it('여행을 저장할 때 항공편이 장소와 고정 일정으로 들어가요', () => {
    const pending = applyFlightLegs([], [{ label: '가는 편', input: out }, { label: '오는 편', input: back }], STAMP);
    const saved = withPendingFlights(trip, pending, STAMP);
    expect(saved.places).toHaveLength(2);
    expect(saved.schedule.map((item) => [item.date, item.start, item.fixed])).toEqual([
      ['2026-12-14', '08:00', true],
      ['2026-12-17', '18:00', true],
    ]);
  });

  it('임시저장한 항공편은 모양이 맞는 것만 다시 읽어요', () => {
    const pending = applyFlightLegs([], [{ label: '가는 편', input: out }], STAMP);
    expect(parsePendingFlights(JSON.stringify(pending))).toHaveLength(1);
    expect(parsePendingFlights('{"x":1}')).toEqual([]);
    expect(parsePendingFlights('망가진 값')).toEqual([]);
    expect(parsePendingFlights(JSON.stringify([{ ...pending[0], providerId: 'sample:1' }]))).toEqual([]);
  });
});

describe('사진 살펴보는 중 안심 안내', () => {
  it('서버에 올리지 않음·위치 공유 안 됨·공유는 직접 할 때만을 알려요', () => {
    render(<PhotoPrivacyNote />);
    expect(screen.getByRole('heading', { name: '사진 정보는 안전하게 이 기기에만 있어요' })).toBeTruthy();
    expect(screen.getByText('서버에 올리지 않아요.')).toBeTruthy();
    expect(screen.getByText('촬영 위치는 공유되지 않아요.')).toBeTruthy();
    expect(screen.getByText('공유는 내가 정할 때만.')).toBeTruthy();
  });
});
