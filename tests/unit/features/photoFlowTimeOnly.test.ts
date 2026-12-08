/**
 * 위치 없는 사진은 시간으로만 판단해요: 시각 순으로 줄 세우고 60분 넘게 떨어지면 나누고, 머문 곳 사이 그 시각 자리에 끼워요.
 * (아이폰 Safari는 사진을 고를 때 위치를 빼는 경우가 많아요.)
 */
import { describe, expect, it } from 'vitest';
import { type FlowPhotoInput, buildPhotoFlow } from '@/domain/photoFlow';
import { DEFAULT_MATCH_THRESHOLDS } from '@/domain/photoMatch';
import { dayTimeline, timeOnlyGroups, untimedDayOnly } from '@/features/photoflow/timeOnly';
import { makeTrip } from '../helpers/factories';

const D = '2026-11-04';
const trip = makeTrip({ startDate: D, endDate: '2026-11-05', timezone: 'Asia/Seoul' });
const at = (id: string, time: string, gps?: [number, number]): FlowPhotoInput => ({ id, takenAt: `${D}T${time}:00`, offset: '+09:00', ...(gps ? { lat: gps[0], lng: gps[1] } : {}) });

describe('위치 없는 사진: 시간으로만 놓기', () => {
  it('위치가 하나도 없으면 고른 순서와 상관없이 시각 순으로, 60분 넘게 떨어지면 다른 묶음이에요', () => {
    // 일부러 뒤섞어 고른 순서
    const inputs = [at('c', '13:30'), at('a', '09:00'), at('d', '14:10'), at('b', '09:40'), { id: 'x' }];
    const flow = buildPhotoFlow(inputs, trip, { thresholds: DEFAULT_MATCH_THRESHOLDS });
    const day = flow.days.find((item) => item.date === D);
    expect(day?.stops).toHaveLength(0);
    const groups = timeOnlyGroups(day!, flow);
    expect(groups.map((group) => [group.photoIds, group.start, group.end])).toEqual([
      [['a', 'b'], '09:00', '09:40'],
      [['c', 'd'], '13:30', '14:10'],
    ]);
    expect(dayTimeline(day!, flow, groups).map((entry) => (entry.kind === 'time' ? entry.group.start : entry.stop.id))).toEqual(['09:00', '13:30']);
    expect(untimedDayOnly(day!, groups)).toEqual([]);
  });

  it('위치 있는 머문 곳 사이에 위치 없는 묶음을 그 시각 자리에 끼우고, 머문 곳 번호는 그대로예요', () => {
    const inputs = [at('g1', '09:00', [37.5665, 126.978]), at('g2', '09:20', [37.5666, 126.9781]), at('n1', '11:00'), at('g3', '15:00', [37.55, 127.0]), at('n2', '18:00')];
    const flow = buildPhotoFlow(inputs, trip, { thresholds: DEFAULT_MATCH_THRESHOLDS });
    const day = flow.days.find((item) => item.date === D)!;
    expect(day.stops).toHaveLength(2);
    const timeline = dayTimeline(day, flow, timeOnlyGroups(day, flow));
    expect(timeline.map((entry) => (entry.kind === 'time' ? `t:${entry.group.start}` : `s${entry.index + 1}`))).toEqual(['s1', 't:11:00', 's2', 't:18:00']);
  });
});
