/**
 * 사진 흐름 화면 테스트용 손으로 만든 TripFlow (엔진 없이).
 * 1일: 센소지(위치·시각 확실·사진 3장) → 시부야(시각 추정) → 이름 없는 숙소(시각 확인 필요) + 위치 없는 사진, 들르지 않은 곳 1
 * 2일: 이름 없는 곳 1. 기간 밖 1, 시각 없음 1, 질문 3개(새벽·여러 후보·기기 시계).
 */
import type { FlowStop, ResolvedPhoto, TripFlow } from '@/domain/photoFlow';

export function flowPhoto(id: string, time: string, lat?: number, lng?: number, date = '2026-11-20'): ResolvedPhoto {
  return { id, timeSource: 'exif-offset', instant: Date.parse(`${date}T${time}:00+09:00`), local: { date, time, timezone: 'Asia/Tokyo' }, lat, lng };
}

export function flowStop(id: string, photoIds: string[], over: Partial<FlowStop> = {}): FlowStop {
  return {
    id,
    date: '2026-11-20',
    start: '10:00',
    end: '10:30',
    timezone: 'Asia/Tokyo',
    lat: 35.71,
    lng: 139.79,
    photoIds,
    coverPhotoId: photoIds[0] as string,
    kind: 'stop',
    plan: 'unknown',
    confidence: 'high',
    reasons: ['GPS와 정확한 시각이 있어요.'],
    ...over,
  };
}

export function flowFixture(): TripFlow {
  return {
    days: [
      {
        date: '2026-11-20',
        stops: [
          flowStop('a', ['p1', 'p2', 'p3'], { start: '10:00', end: '11:00', plan: 'planned', place: { id: 'sensoji', name: '센소지', meters: 80 } }),
          flowStop('b', ['p4'], { start: '13:00', end: '13:00', lat: 35.66, lng: 139.7, confidence: 'medium', plan: 'unplanned', place: { id: 'shibuya', name: '시부야', meters: 220 } }),
          flowStop('c', ['p5'], { start: '22:00', end: '22:00', lat: 35.68, lng: 139.76, confidence: 'low', kind: 'lodging' }),
        ],
        moves: [
          { fromStopId: 'a', toStopId: 'b', km: 9.2, minutes: 120, mode: 'transit' },
          { fromStopId: 'b', toStopId: 'c', km: 3.4, minutes: 540, mode: 'transit' },
        ],
        dayOnlyPhotoIds: ['p6'],
        skippedPlaceIds: ['tower'],
      },
      { date: '2026-11-21', stops: [flowStop('d', ['p7'], { date: '2026-11-21', start: '09:00', end: '09:00' })], moves: [], dayOnlyPhotoIds: [], skippedPlaceIds: [] },
    ],
    outsidePhotoIds: ['p8'],
    noTimePhotoIds: ['p9'],
    questions: [
      { kind: 'late-night', photoIds: ['p5'], date: '2026-11-21', message: '새벽 사진' },
      { kind: 'ambiguous-place', stopId: 'c', candidates: [{ id: 'hotel', name: '호텔', meters: 40 }], message: '어느 곳이에요?' },
      { kind: 'device-clock', device: 'Canon EOS', offsetMinutes: -60, message: '시계가 1시간 빨라요' },
    ],
    deviceHints: [],
    resolved: [flowPhoto('p1', '10:00', 35.711, 139.796), flowPhoto('p2', '10:20', 35.711, 139.796), flowPhoto('p3', '11:00', 35.72, 139.8), flowPhoto('p4', '13:00', 35.66, 139.7), flowPhoto('p5', '22:00', 35.68, 139.76), flowPhoto('p6', '15:00'), flowPhoto('p7', '09:00', 35.7, 139.7, '2026-11-21')],
    stats: { total: 9, withTime: 8, withGps: 6, bySource: { 'exif-offset': 8, 'gps-utc': 0, 'place-timezone': 0, 'assumed-trip-tz': 0, none: 1 } },
  };
}

