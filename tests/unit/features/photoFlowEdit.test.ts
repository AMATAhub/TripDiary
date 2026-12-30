/**
 * 사진 흐름 미리보기의 고치기·저장 계획 (src/features/photoflow/flowEdit.ts) — 손으로 만든 TripFlow로 확인해요.
 */
import { describe, expect, it } from 'vitest';
import type { FlowStop } from '@/domain/photoFlow';
import { photoMetaSchema } from '@/domain/types';
import { applyOps, buildSavePlan, defaultVisit, moveText, pendingReview, questionKey, stopKey, stopTimeText } from '@/features/photoflow/flowEdit';
import { flowFixture as fixture, flowPhoto, flowStop } from '../helpers/photoFlowFixture';

const noReview = { answered: new Set<string>(), deviceOffsets: {} };

describe('applyOps — 고친 것을 엔진 결과 위에', () => {
  it('고친 것이 없으면 원본을 바꾸지 않은 복사본이에요', () => {
    const source = fixture();
    const edited = applyOps(source, []);
    expect(edited.flow).toEqual(source);
    expect(edited.flow.days[0]).not.toBe(source.days[0]);
  });

  it('나누기: 그 사진부터 새 머문 곳이 되고 시각·중심이 다시 맞춰져요. 원본은 그대로예요', () => {
    const source = fixture();
    const { flow, reshaped } = applyOps(source, [{ kind: 'split', photoId: 'p3' }]);
    const stops = flow.days[0]?.stops ?? [];
    expect(stops.map((item) => item.photoIds)).toEqual([['p1', 'p2'], ['p3'], ['p4'], ['p5']]);
    expect(stops[0]?.end).toBe('10:20');
    expect(stops[1]?.start).toBe('11:00');
    expect(stops[1]?.coverPhotoId).toBe('p3');
    expect(stops[1]?.lat).toBe(35.72);
    expect(reshaped.has(stops[1]?.id as string)).toBe(true);
    // 새 구간은 어림하고, 그대로인 구간은 엔진 값을 써요
    expect(flow.days[0]?.moves).toHaveLength(3);
    expect(flow.days[0]?.moves[2]).toEqual(source.days[0]?.moves[1]);
    expect(source.days[0]?.stops).toHaveLength(3);
  });

  it('첫 사진으로는 나누지 않아요(이미 처음이에요)', () => {
    expect(applyOps(fixture(), [{ kind: 'split', photoId: 'p1' }]).flow.days[0]?.stops).toHaveLength(3);
  });

  it('합치기: 앞 머문 곳과 하나로, 확신은 낮은 쪽을 따라요', () => {
    const { flow } = applyOps(fixture(), [{ kind: 'merge', photoId: 'p4' }]);
    const merged = flow.days[0]?.stops[0];
    expect(merged?.photoIds).toEqual(['p1', 'p2', 'p3', 'p4']);
    expect(merged?.start).toBe('10:00');
    expect(merged?.end).toBe('13:00');
    expect(merged?.confidence).toBe('medium');
    expect(merged?.place?.name).toBe('센소지');
    expect(flow.days[0]?.moves).toHaveLength(1);
  });

  it('여러 곳 합치기: 처음 고른 곳부터 마지막 고른 곳까지 사이의 곳도 함께 한 곳이 돼요', () => {
    const edited = applyOps(fixture(), [{ kind: 'merge-many', photoIds: ['p1', 'p5'] }]);
    const [merged, ...rest] = edited.flow.days[0]?.stops ?? [];
    expect(rest).toEqual([]);
    expect(merged?.photoIds).toEqual(['p1', 'p2', 'p3', 'p4', 'p5']);
    expect(edited.reshaped.has(merged?.id as string)).toBe(true);
    expect(edited.flow.days[0]?.moves).toEqual([]);
    // 다른 날은 그대로예요
    expect(edited.flow.days[1]).toEqual(fixture().days[1]);
  });

  it('여러 곳 합치기: 사용자가 정한 장소가 있으면 그 장소로 남고, 한 곳만 고르면 그대로예요', () => {
    const place = { id: 'mine', name: '내가 고른 곳', meters: 0, source: 'user' as const };
    const { flow, userPlaced } = applyOps(fixture(), [{ kind: 'place', photoId: 'p4', place }, { kind: 'merge-many', photoIds: ['p1', 'p4'] }]);
    expect(flow.days[0]?.stops[0]?.place?.name).toBe('내가 고른 곳');
    expect(userPlaced.has(flow.days[0]?.stops[0]?.id as string)).toBe(true);
    expect(applyOps(fixture(), [{ kind: 'merge-many', photoIds: ['p1'] }]).flow.days[0]?.stops).toHaveLength(3);
  });

  it('나눈 뒤 다시 합치면 사진 묶음이 처음과 같아요', () => {
    const { flow } = applyOps(fixture(), [
      { kind: 'split', photoId: 'p2' },
      { kind: 'merge', photoId: 'p2' },
    ]);
    expect(flow.days[0]?.stops[0]?.photoIds).toEqual(['p1', 'p2', 'p3']);
  });

  it('다른 날로: 머문 곳을 그날 시간순 자리에 넣고, 빈 날은 없애요', () => {
    const { flow } = applyOps(fixture(), [{ kind: 'move-stop', photoId: 'p7', date: '2026-11-20' }]);
    expect(flow.days).toHaveLength(1);
    expect(flow.days[0]?.stops.map((item) => item.id)).toEqual(['d', 'a', 'b', 'c']);
    expect(flow.days[0]?.stops[0]?.date).toBe('2026-11-20');
  });

  it('다른 날로 옮긴 곳은 모양을 바꾼 곳이라 자동 연결(gps)·근거로 저장하지 않아요', () => {
    const edited = applyOps(fixture(), [{ kind: 'move-stop', photoId: 'p1', date: '2026-11-21' }]);
    expect(edited.reshaped.has('a')).toBe(true);
    const plan = buildSavePlan(edited, null, { visits: {} });
    const moved = plan.photos.find((photo) => photo.id === 'p1');
    expect(moved?.date).toBe('2026-11-21');
    expect(moved?.linkSource).not.toBe('gps');
    expect(moved?.evidence).toBeUndefined();
  });

  it('여러 번 이어 나눠도 머문 곳 id는 80자 안이고 서로 달라서 저장할 때 버려지지 않아요', () => {
    const long = (n: number) => `ph_${'x'.repeat(20)}${n}`;
    const source = fixture();
    const ids = [1, 2, 3, 4, 5].map(long);
    source.resolved.push(...ids.map((id, i) => flowPhoto(id, `16:${String(i * 10).padStart(2, '0')}`, 35.7, 139.75)));
    source.days[0]?.stops.push(flowStop(`stop-${ids[0]}`, ids, { start: '16:00', end: '16:40', lat: 35.7, lng: 139.75 }));
    const edited = applyOps(source, ids.slice(1).map((photoId) => ({ kind: 'split' as const, photoId })));
    const stops = edited.flow.days[0]?.stops.filter((stop) => ids.includes(stop.photoIds[0] as string)) ?? [];
    expect(stops.map((stop) => stop.photoIds)).toEqual(ids.map((id) => [id]));
    expect(stops.every((stop) => stop.id.length <= 80)).toBe(true);
    expect(new Set(stops.map((stop) => stop.id)).size).toBe(5);
    // 다시 계산해도 같은 id
    expect(applyOps(source, ids.slice(1).map((photoId) => ({ kind: 'split' as const, photoId }))).flow.days[0]?.stops.map((stop) => stop.id)).toEqual(edited.flow.days[0]?.stops.map((stop) => stop.id));
    const plan = buildSavePlan(edited, null, { visits: {} });
    for (const id of ids) {
      const planned = plan.photos.find((photo) => photo.id === id);
      const meta = photoMetaSchema.parse({ id, tripId: 't', fileName: 'a.jpg', stopId: planned?.stopId, createdAt: '2026-11-20T00:00:00.000Z' });
      expect(meta.stopId).toBe(planned?.stopId);
      expect(meta.stopId).toBeDefined();
    }
  });

  it('위치 없는 사진을 다른 날로 옮기면 새 날이 생겨요', () => {
    const { flow } = applyOps(fixture(), [{ kind: 'move-photos', photoIds: ['p6'], date: '2026-11-22' }]);
    expect(flow.days.map((day) => day.date)).toEqual(['2026-11-20', '2026-11-21', '2026-11-22']);
    expect(flow.days[0]?.dayOnlyPhotoIds).toEqual([]);
    expect(flow.days[2]?.dayOnlyPhotoIds).toEqual(['p6']);
  });

  it('장소 바꾸기·지우기는 사용자가 고른 것으로 남아요. 없는 사진을 가리키면 건너뛰어요', () => {
    const edited = applyOps(fixture(), [
      { kind: 'place', photoId: 'p5', place: { id: 'hotel', name: '호텔', meters: 40 } },
      { kind: 'place', photoId: 'p4', place: null },
      { kind: 'place', photoId: 'nope', place: null },
    ]);
    const stops = edited.flow.days[0]?.stops ?? [];
    expect(stops[2]?.place?.name).toBe('호텔');
    expect(stops[1]?.place).toBeUndefined();
    expect(edited.userPlaced.has('c')).toBe(true);
    expect(edited.userPlaced.has('b')).toBe(true);
  });
});

describe('pendingReview — 애매한 것만 모아요', () => {
  it('질문과, 확실하지 않은 제안 장소를 보여 줘요 (애매한 장소 질문이 있는 곳은 한 번만)', () => {
    const items = pendingReview(applyOps(fixture(), []), noReview);
    expect(items.map((item) => item.key)).toEqual(['late:2026-11-21:p5', 'place:c', 'clock:Canon EOS', 'confirm:p4']);
  });

  it('답한 것·새벽 모드·기기 보정·사용자가 고른 장소는 빠져요', () => {
    const edited = applyOps(fixture(), [
      { kind: 'place', photoId: 'p5', place: { id: 'hotel', name: '호텔', meters: 40 } },
      { kind: 'confirm', photoId: 'p4' },
    ]);
    expect(pendingReview(edited, { answered: new Set(), lateNightMode: 'previous-day', deviceOffsets: { 'Canon EOS': -60 } })).toEqual([]);
    const first = fixture().questions[0];
    expect(first && questionKey(first)).toBe('late:2026-11-21:p5');
    expect(pendingReview(applyOps(fixture(), []), { answered: new Set(['late:2026-11-21:p5', 'place:c', 'clock:Canon EOS', 'confirm:p4']), deviceOffsets: {} })).toEqual([]);
  });
});

describe('같은 곳이었나요? — 가까운 두 곳만 물어요', () => {
  /** 10:00, 10:30, 11:00에 200m씩 떨어진 세 곳 */
  const wide = (over: Partial<FlowStop> = {}) => {
    const flow = fixture();
    const spots = ['10:00', '10:30', '11:00'].map((time, i) => ({ id: `w${i}`, time, lat: 35.71 + i * 0.0018 }));
    flow.questions = [];
    flow.resolved = spots.map((spot) => flowPhoto(spot.id, spot.time, spot.lat, 139.79));
    flow.days = [{ date: '2026-11-20', stops: spots.map((spot, i) => flowStop(`s${i}`, [spot.id], { start: spot.time, end: spot.time, lat: spot.lat, ...(i === 1 ? over : {}) })), moves: [], dayOnlyPhotoIds: [], skippedPlaceIds: [] }];
    return flow;
  };
  const keys = (flow = wide(), ops: Parameters<typeof applyOps>[1] = [], answered: string[] = []) => pendingReview(applyOps(flow, ops), { answered: new Set(answered), deviceOffsets: {} }).map((item) => item.key);

  it('같은 곳이면 합쳐지고 남은 경계만, 다른 곳이면 그 질문만 사라져요', () => {
    expect(keys()).toEqual(['same:w1', 'same:w2']);
    expect(keys(wide(), [{ kind: 'merge', photoId: 'w1' }])).toEqual(['same:w2']);
    expect(keys(wide(), [], ['same:w1'])).toEqual(['same:w2']);
    const all = applyOps(wide(), [{ kind: 'merge', photoId: 'w1' }, { kind: 'merge', photoId: 'w2' }]);
    expect(all.flow.days[0]?.stops.map((stop) => stop.photoIds)).toEqual([['w0', 'w1', 'w2']]);
  });

  it('멀거나 오래 뒤이거나, 위치·시각을 추정한 곳, 숙소, 사용자가 나눈 곳은 묻지 않아요', () => {
    const far = wide();
    far.resolved = far.resolved.map((photo, i) => ({ ...photo, lat: 35.71 + i * 0.0036 }));
    expect(keys(far)).toEqual([]);
    const later = wide();
    later.resolved = later.resolved.map((photo, i) => ({ ...photo, instant: (photo.instant as number) + i * 45 * 60_000 }));
    expect(keys(later)).toEqual([]);
    for (const over of [{ approx: true }, { guess: true }, { estimatedTime: true }, { kind: 'lodging' as const }]) expect(keys(wide(over))).toEqual([]);
    expect(keys(wide(), [{ kind: 'merge', photoId: 'w1' }, { kind: 'split', photoId: 'w1' }])).toEqual(['same:w2']);
  });

  it('서로 다른 담은 장소로 맞은 두 곳은 묻지 않아요', () => {
    const flow = wide({ place: { id: 'b', name: '절', meters: 10 } });
    (flow.days[0]?.stops[0] as FlowStop).place = { id: 'a', name: '숲', meters: 10 };
    expect(keys(flow)).toEqual(['same:w2']);
  });
});

describe('buildSavePlan — 확실한 것만 자동으로', () => {
  it('확신 높음은 장소에 자동 연결(gps)하고 다녀옴 기본 켜짐, 나머지는 날짜에만', () => {
    const plan = buildSavePlan(applyOps(fixture(), []), { visits: [] }, { visits: {} });
    const byId = new Map(plan.photos.map((item) => [item.id, item]));
    expect(byId.get('p1')).toMatchObject({ date: '2026-11-20', placeId: 'sensoji', linkSource: 'gps', visit: { key: 'p1' }, evidence: ['GPS와 정확한 시각이 있어요.'] });
    expect(byId.get('p4')).toMatchObject({ placeId: undefined, linkSource: 'none', visit: undefined });
    expect(byId.get('p6')).toEqual({ id: 'p6', date: '2026-11-20', linkSource: 'none' });
    // 이름 없는 곳(p7)은 확신이 높아도 다녀옴 기본값이 꺼져요
    expect(plan.visits).toEqual([{ key: 'p1', date: '2026-11-20', title: '센소지', time: '10:00', placeId: 'sensoji' }]);
    // 직접 켜면 "이름 없는 곳"으로 남겨요
    expect(buildSavePlan(applyOps(fixture(), []), null, { visits: { p7: true } }).visits.at(-1)).toEqual({ key: 'p7', date: '2026-11-21', title: '이름 없는 곳', time: '09:00', placeId: undefined });
    expect(plan.skipped).toEqual({ outside: 1, noTime: 1, otherDays: 0 });
  });

  it('확인한 장소는 직접 고른 것(user)으로, 다녀옴을 끄면 방문 기록을 만들지 않아요', () => {
    const edited = applyOps(fixture(), [{ kind: 'confirm', photoId: 'p4' }]);
    const plan = buildSavePlan(edited, { visits: [] }, { visits: { p1: false, p4: true, p7: false } });
    expect(plan.photos.find((item) => item.id === 'p4')).toMatchObject({ placeId: 'shibuya', linkSource: 'user', visit: { key: 'p4' } });
    expect(plan.photos.find((item) => item.id === 'p1')).toMatchObject({ placeId: 'sensoji', linkSource: 'gps', visit: undefined });
    expect(plan.visits.map((visit) => visit.title)).toEqual(['시부야']);
  });

  it('같은 날 같은 장소의 방문 기록이 이미 있으면 새로 만들지 않고 이어 붙여요', () => {
    const plan = buildSavePlan(applyOps(fixture(), []), { visits: [{ id: 'v1', date: '2026-11-20', placeId: 'sensoji', title: '센소지', memo: '', updatedAt: '2026-01-01T00:00:00.000Z' }] }, { visits: { p7: false } });
    expect(plan.visits).toEqual([]);
    expect(plan.photos.find((item) => item.id === 'p2')?.visit).toEqual({ id: 'v1' });
  });

  it('오늘만 담기: 다른 날 사진은 세기만 하고, 시각 없는 사진은 고른 날에 담아요', () => {
    const plan = buildSavePlan(applyOps(fixture(), []), null, { visits: {}, onlyDate: '2026-11-21', noTimeDate: '2026-11-21' });
    expect(plan.photos.map((item) => item.id)).toEqual(['p7', 'p9']);
    expect(plan.skipped).toEqual({ outside: 1, noTime: 0, otherDays: 6 });
  });

  it('숙소·이름 없는 곳은 다녀옴 기본값이 꺼져요', () => {
    const [day] = fixture().days;
    expect(day?.stops.map(defaultVisit)).toEqual([true, false, false]);
    expect(stopKey(day?.stops[1] as FlowStop)).toBe('p4');
  });
});

describe('moveText', () => {
  it('거리·시간·수단을 "추정"으로 밝혀요', () => {
    expect(moveText({ km: 1.24, minutes: 15, mode: 'walk' })).toBe('약 1.2 km · 15분 · 걸어서(추정)');
    expect(moveText({ km: 1160.4, minutes: 135, mode: 'flight' })).toBe('약 1160 km · 2시간 15분 · 비행(추정)');
    expect(moveText({ km: 12, minutes: 60, mode: 'drive' })).toBe('약 12 km · 1시간 · 차(추정)');
  });
});

describe('자정 넘은 새벽 머문 곳 (전날에 붙은 곳)', () => {
  /** 11/20 밤 23:40 → 11/21 01:10 사진을 11/20에 붙인 흐름 */
  function lateFlow() {
    const base = fixture();
    base.resolved.push(flowPhoto('n1', '23:40', 35.69, 139.7), flowPhoto('n2', '01:10', 35.69, 139.7, '2026-11-21'));
    base.days[0]?.stops.push(flowStop('n', ['n1', 'n2'], { start: '23:40', end: '01:10', lat: 35.69, lng: 139.7, confidence: 'low' }));
    return base;
  }

  it('끝 시각이 다음 날이면 "다음 날"을 붙여요', () => {
    const flow = lateFlow();
    const stops = flow.days[0]?.stops ?? [];
    expect(stopTimeText(stops[3] as FlowStop, flow)).toBe('23:40 – 다음 날 01:10');
    expect(stopTimeText(stops[0] as FlowStop, flow)).toBe('10:00–11:00');
    expect(stopTimeText(flowStop('x', ['n2'], { start: '01:10', end: '01:10' }), flow)).toBe('다음 날 01:10');
  });

  it('다른 날로 옮긴 곳은 그날 시각 자리에, 새벽 머문 곳은 전날 밤 뒤에 두고, 합치면 앞 곳 시작 → 뒤 곳 끝이에요', () => {
    const moved = applyOps(lateFlow(), [{ kind: 'move-stop', photoId: 'p7', date: '2026-11-20' }]).flow;
    expect(moved.days[0]?.stops.map((item) => item.id)).toEqual(['d', 'a', 'b', 'c', 'n']);
    const early = applyOps(lateFlow(), [{ kind: 'split', photoId: 'n2' }, { kind: 'move-stop', photoId: 'p7', date: '2026-11-20' }]).flow;
    expect(early.days[0]?.stops.map((item) => item.photoIds[0])).toEqual(['p7', 'p1', 'p4', 'p5', 'n1', 'n2']);
    const merged = applyOps(lateFlow(), [{ kind: 'merge', photoId: 'n1' }]).flow.days[0]?.stops.at(-1);
    expect(merged).toMatchObject({ start: '22:00', end: '01:10', photoIds: ['p5', 'n1', 'n2'] });
    // 새로 생긴 구간의 시간은 순간 차이로 (자정을 넘어도 음수가 아니에요)
    const split = applyOps(lateFlow(), [{ kind: 'split', photoId: 'n2' }]).flow.days[0];
    expect(split?.moves.at(-1)).toMatchObject({ minutes: 90 });
  });
});
