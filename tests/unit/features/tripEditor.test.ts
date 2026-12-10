import { describe, expect, it } from 'vitest';
import { countDays } from '@/domain/date';
import { tripSchema } from '@/domain/types';
import {
  addCompanion,
  addDestination,
  applyDestinations,
  draftKey,
  dragRange,
  emptyForm,
  firstInvalid,
  formFromTrip,
  formToTrip,
  moveFocus,
  monthWeeks,
  normalizeRange,
  outsideRangeCounts,
  parseDestinationInput,
  parseDraft,
  parseTrip,
  pickDate,
  prefillForm,
  previewRange,
  revealMonth,
  sanitizeBudget,
  serializeDraft,
  timezoneForDestinations,
  validateForm,
} from '@/features/trip-editor/model';

const meta = { id: 'trip_x', nowIso: '2026-11-14T00:00:00.000Z' };

function filled() {
  let form = emptyForm('2026-11-14');
  const dest = parseDestinationInput('교토');
  form = applyDestinations(form, addDestination([], dest));
  return form;
}

describe('범위 선택', () => {
  it('처음 누르면 당일 범위로 시작하고, 다음 클릭이 종료일이 돼요', () => {
    const first = pickDate({ start: '2026-11-01', end: '2026-11-03', picking: false }, '2026-11-10').range;
    expect(first).toEqual({ start: '2026-11-10', end: '2026-11-10', picking: true });
    const second = pickDate(first, '2026-11-13').range;
    expect(second).toEqual({ start: '2026-11-10', end: '2026-11-13', picking: false });
  });

  it('같은 날을 다시 누르면 당일 여행', () => {
    const second = pickDate({ start: '2026-11-10', end: '2026-11-10', picking: true }, '2026-11-10').range;
    expect(second).toEqual({ start: '2026-11-10', end: '2026-11-10', picking: false });
  });

  it('거꾸로 고르면 순서를 바로잡아요', () => {
    expect(pickDate({ start: '2026-11-10', end: '2026-11-10', picking: true }, '2026-11-05').range).toMatchObject({ start: '2026-11-05', end: '2026-11-10' });
    expect(normalizeRange('2026-03-02', '2026-02-27').range).toEqual({ start: '2026-02-27', end: '2026-03-02' });
  });

  it('월말·윤일을 넘어가도 일수가 맞아요', () => {
    const { range } = normalizeRange('2028-02-27', '2028-03-01');
    expect(countDays(range.start, range.end)).toBe(4); // 2/27, 2/28, 2/29, 3/1
    expect(countDays('2027-02-27', '2027-03-01')).toBe(3);
  });

  it('최대 120일을 넘으면 끝을 잘라요', () => {
    const result = normalizeRange('2026-01-01', '2026-12-31');
    expect(result.clamped).toBe(true);
    expect(countDays(result.range.start, result.range.end)).toBe(120);
    expect(normalizeRange('2026-01-01', '2026-04-30').clamped).toBe(false); // 정확히 120일
  });

  it('드래그: 앞으로·뒤로 끌어도 범위가 맞고, 뒤로 길게 끌면 시작을 잘라요', () => {
    expect(dragRange('2026-11-10', '2026-11-14').range).toEqual({ start: '2026-11-10', end: '2026-11-14', picking: false });
    expect(dragRange('2026-11-10', '2026-11-07').range).toEqual({ start: '2026-11-07', end: '2026-11-10', picking: false });
    const long = dragRange('2026-12-31', '2026-01-01');
    expect(long.clamped).toBe(true);
    expect(long.range.end).toBe('2026-12-31');
    expect(countDays(long.range.start, long.range.end)).toBe(120);
  });

  it('선택 중 미리보기', () => {
    const state = { start: '2026-11-10', end: '2026-11-10', picking: true };
    expect(previewRange(state, '2026-11-12')).toEqual({ start: '2026-11-10', end: '2026-11-12' });
    expect(previewRange({ ...state, picking: false }, '2026-11-12')).toEqual({ start: '2026-11-10', end: '2026-11-10' });
    expect(previewRange(state, null)).toEqual({ start: '2026-11-10', end: '2026-11-10' });
  });
});

describe('달력 키보드', () => {
  it('방향키·Home/End·PageUp/Down', () => {
    expect(moveFocus('2026-11-30', 'ArrowRight')).toBe('2026-12-01');
    expect(moveFocus('2026-03-01', 'ArrowLeft')).toBe('2026-02-28');
    expect(moveFocus('2028-02-29', 'ArrowDown')).toBe('2028-03-07');
    expect(moveFocus('2026-11-14', 'ArrowUp')).toBe('2026-11-07');
    expect(moveFocus('2026-11-14', 'Home')).toBe('2026-11-08'); // 토요일 → 그 주 일요일
    expect(moveFocus('2026-11-14', 'End')).toBe('2026-11-14');
    expect(moveFocus('2026-01-31', 'PageDown')).toBe('2026-02-28');
    expect(moveFocus('2028-01-31', 'PageDown')).toBe('2028-02-29');
    expect(moveFocus('2026-01-15', 'PageUp')).toBe('2025-12-15');
    expect(moveFocus('2026-01-15', 'PageDown', true)).toBe('2027-01-15');
  });

  it('포커스한 날이 보이도록 달을 옮겨요', () => {
    expect(revealMonth('2026-11-20', '2026-11-01', 2)).toBe('2026-11-01');
    expect(revealMonth('2026-12-20', '2026-11-01', 2)).toBe('2026-11-01');
    expect(revealMonth('2027-01-02', '2026-11-01', 2)).toBe('2026-12-01');
    expect(revealMonth('2026-10-31', '2026-11-01', 2)).toBe('2026-10-01');
    expect(revealMonth('2027-01-02', '2026-11-01', 1)).toBe('2027-01-01');
  });

  it('달 칸 배치', () => {
    const weeks = monthWeeks('2028-02-10');
    expect(weeks.flat().filter(Boolean)).toHaveLength(29);
    expect(weeks[0]?.[2]).toBe('2028-02-01'); // 2028-02-01은 화요일
    expect(weeks.every((week) => week.length === 7)).toBe(true);
  });
});

describe('목적지', () => {
  it('사전에 있는 도시는 나라·좌표를 채워요', () => {
    expect(parseDestinationInput('Kyoto')).toMatchObject({ city: '교토', country: '일본', countryCode: '392' });
    expect(parseDestinationInput('일본 오사카')).toMatchObject({ city: '오사카', country: '일본' });
  });
  it('사전에 없으면 입력 그대로', () => {
    expect(parseDestinationInput('  경기도   양평 ')).toMatchObject({ city: '경기도 양평', country: '' });
    expect(parseDestinationInput('일본 시코쿠')).toMatchObject({ city: '시코쿠', country: '일본', countryCode: '392' });
    expect(parseDestinationInput('일본')).toMatchObject({ city: '일본', country: '일본' });
    expect(parseDestinationInput('   ')).toBeNull();
  });
  it('중복·개수 제한과 시간대 자동 채움', () => {
    const kyoto = parseDestinationInput('교토');
    const once = addDestination([], kyoto);
    expect(addDestination(once, kyoto)).toHaveLength(1);
    const many = Array.from({ length: 12 }, (_, i) => ({ city: `c${i}`, country: '', countryCode: '' }));
    expect(addDestination(many, kyoto)).toHaveLength(12);
    expect(timezoneForDestinations(once)).toBe('Asia/Tokyo');
    expect(timezoneForDestinations([{ city: '일본', country: '일본', countryCode: '392' }])).toBe('Asia/Tokyo');
    expect(timezoneForDestinations([{ city: '어딘가', country: '', countryCode: '' }])).toBeUndefined();
  });
  it('직접 고친 이름·시간대는 덮어쓰지 않아요', () => {
    const base = { ...emptyForm('2026-11-14'), name: '내 이름', nameTouched: true, timezone: 'Asia/Seoul', tzTouched: true };
    const next = applyDestinations(base, [parseDestinationInput('도쿄')!]);
    expect(next.name).toBe('내 이름');
    expect(next.timezone).toBe('Asia/Seoul');
    const auto = applyDestinations(emptyForm('2026-11-14'), [parseDestinationInput('도쿄')!]);
    expect(auto.name).toBe('도쿄 여행');
    expect(auto.timezone).toBe('Asia/Tokyo');
  });
});

describe('폼 ↔ Trip', () => {
  it('올바른 폼은 tripSchema를 통과해요', () => {
    const form = { ...filled(), budget: '1200000', lodging: '기온 호텔', companions: ['지우'] };
    expect(validateForm(form)).toEqual({});
    const result = parseTrip(form, null, meta);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(tripSchema.safeParse(result.trip).success).toBe(true);
      expect(result.trip).toMatchObject({ id: 'trip_x', rev: 0, budget: 1200000, timezone: 'Asia/Tokyo', lodging: { name: '기온 호텔' } });
      expect(result.trip.createdAt).toBe(meta.nowIso);
    }
  });

  it('이름 60자 제한', () => {
    const form = filled();
    expect(validateForm({ ...form, name: 'a'.repeat(60) }).name).toBeUndefined();
    expect(validateForm({ ...form, name: 'a'.repeat(61) }).name).toMatch(/60자/);
    expect(validateForm({ ...form, name: '   ' }).name).toMatch(/입력/);
  });

  it('도시 없음·기간 120일 초과·거꾸로·선택 중·시간대 오류', () => {
    const form = filled();
    expect(validateForm({ ...form, destinations: [] }).destinations).toBeTruthy();
    expect(validateForm({ ...form, startDate: '2026-01-01', endDate: '2026-04-30' }).dates).toBeUndefined();
    expect(validateForm({ ...form, startDate: '2026-01-01', endDate: '2026-05-01' }).dates).toMatch(/120일/);
    expect(validateForm({ ...form, startDate: '2026-05-01', endDate: '2026-04-01' }).dates).toBeTruthy();
    expect(validateForm(form, { picking: true }).dates).toMatch(/돌아오는 날/);
    // 하루 시작·마무리는 더 이상 검사하지 않아요(설정 없앰)
    expect(validateForm({ ...form, dayStart: '21:00', dayEnd: '09:00' })).toEqual({});
    expect(validateForm({ ...form, timezone: 'Mars/Base' }).timezone).toBeTruthy();
  });

  it('첫 번째 잘못된 필드를 알려 줘요 (화면 순서: 나라·도시 → 여행 이름)', () => {
    const errors = validateForm({ ...filled(), name: '', destinations: [] });
    expect(firstInvalid(errors)).toBe('destinations');
    expect(firstInvalid(validateForm({ ...filled(), name: '' }))).toBe('name');
    expect(firstInvalid({})).toBeNull();
  });

  it('수정은 장소·일정을 이어받고 비운 선택값은 지워요', () => {
    const created = parseTrip({ ...filled(), budget: '5000', lodging: '숙소' }, null, meta);
    if (!created.ok) throw new Error('생성 실패');
    const existing = { ...created.trip, places: [], schedule: [{ id: 's1', placeId: 'p', date: '2026-11-23', start: '10:00', end: '11:00', fixed: false, travelMinutes: 0, travelSource: 'estimated' as const, updatedAt: meta.nowIso }], rev: 4 };
    const form = { ...formFromTrip(existing), budget: '', lodging: '' };
    const next = formToTrip(form, existing, meta);
    expect(next.schedule).toHaveLength(1);
    expect(next.rev).toBe(4);
    expect(next.budget).toBeUndefined();
    expect(next.lodging).toBeUndefined();
  });

  it('기간 밖 기록 세기 (지우지 않음)', () => {
    const trip = {
      schedule: [
        { id: 'a', placeId: 'p', date: '2026-11-20', start: '10:00', end: '11:00', fixed: false, travelMinutes: 0, travelSource: 'estimated' as const, updatedAt: '' },
        { id: 'b', placeId: 'p', date: '2026-11-25', start: '10:00', end: '11:00', fixed: false, travelMinutes: 0, travelSource: 'estimated' as const, updatedAt: '' },
      ],
      visits: [{ id: 'v', date: '2026-11-19', title: '방문', memo: '', updatedAt: '' }],
      notes: [{ date: '2026-11-26', text: '  ', updatedAt: '' }, { date: '2026-11-27', text: '좋았다', updatedAt: '' }],
    };
    expect(outsideRangeCounts(trip, '2026-11-20', '2026-11-24')).toEqual({ schedule: 1, visits: 1, notes: 1, total: 3 });
    expect(outsideRangeCounts(trip, '2026-11-19', '2026-11-30').total).toBe(0);
  });

  it('예산은 숫자만', () => {
    expect(sanitizeBudget('₩1,200,000원')).toBe('1200000');
    expect(sanitizeBudget('000')).toBe('0');
    expect(sanitizeBudget('12345678901234')).toHaveLength(10);
  });

  it('동행 이름은 중복 없이 20자까지', () => {
    expect(addCompanion(['지우'], '지우')).toEqual(['지우']);
    expect(addCompanion([], '  민서 ')).toEqual(['민서']);
    expect(addCompanion([], 'a'.repeat(30))[0]).toHaveLength(20);
    expect(addCompanion([], '   ')).toEqual([]);
  });
});

describe('주소로 미리 채우기', () => {
  it('city·start·end', () => {
    const form = prefillForm(emptyForm('2026-11-14'), { city: '파리', start: '2026-12-01', end: '2026-12-05' });
    expect(form).toMatchObject({ name: '파리 여행', startDate: '2026-12-01', endDate: '2026-12-05', timezone: 'Europe/Paris' });
  });
  it('잘못된 값은 무시', () => {
    const base = emptyForm('2026-11-14');
    expect(prefillForm(base, { start: '2026-13-40', end: 'x' })).toEqual(base);
    expect(prefillForm(base, { start: '2026-12-05', end: '2026-12-01' })).toMatchObject({ startDate: '2026-12-05', endDate: '2026-12-05' });
  });
});

describe('임시저장', () => {
  it('저장했다가 같은 폼으로 되살려요', () => {
    const form = { ...filled(), themes: ['문화'], companions: ['지우'] };
    expect(parseDraft(serializeDraft(form, null), null)).toEqual(form);
  });
  it('모양이 틀리거나 base가 달라졌으면 버려요', () => {
    const form = filled();
    expect(parseDraft('not json', null)).toBeNull();
    expect(parseDraft(null, null)).toBeNull();
    expect(parseDraft(JSON.stringify({ version: 1, form, base: null }), null)).toBeNull();
    expect(parseDraft(serializeDraft(form, 'A'), 'B')).toBeNull();
    expect(parseDraft(JSON.stringify({ version: 2, base: null, form: { ...form, startDate: '2026-02-30' } }), null)).toBeNull();
  });
  it('키 이름', () => {
    expect(draftKey(null)).toBe('ttotteona:trip-form:v2:new');
    expect(draftKey('trip_1')).toBe('ttotteona:trip-form:v2:trip_1');
  });
});
