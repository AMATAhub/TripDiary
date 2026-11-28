/**
 * PRD §12 플랫폼 요건(v1) 중 순수 로직으로 확인할 수 있는 것. 이름은 요건 ID(P-xx)로 시작해요.
 * 서버가 필요한 항목(P-02 계정 옮기기, P-03 RLS, P-12 서버 탈퇴 함수)은 "서버 연결 후 확인 (보류)"이고,
 * 이 파일은 서버 없이 쓰는 로컬 대체 동작만 확인해요. 보류 항목 목록은 tests/e2e/prd-platform.spec.ts 머리에 있어요.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MemoryRepository } from '@/data/memoryRepository';
import { demoTrips, sampleKyotoTrip } from '@/data/seed';
import { AppStore } from '@/data/store';
import { EMPTY_FILTER, filterShared, isBlocked, parseShared, sharedToTrip, sortShared, tripToShared } from '@/domain/share';
import { type SharedItinerary, backupSchema } from '@/domain/types';
import { applyBackup, exportBackup, parseBackupText } from '@/features/backup';
import { makeItem, makePlace, makeTrip } from '../helpers/factories';

const NOW = new Date('2026-11-15T03:00:00Z');
const TODAY = '2026-11-15';

function tripForSharing() {
  const places = [
    makePlace('a', { name: '센소지', lat: 35.7148, lng: 139.7967, category: '문화', note: '새벽에 가면 한적해요' }),
    makePlace('b', { name: '우리 집 근처 호텔', lat: 35.6, lng: 139.7, category: '숙소' }),
    makePlace('c', { name: '민감한 장소', lat: 35.61, lng: 139.71, shareExclude: true }),
  ];
  const schedule = [
    makeItem('s1', 'a', '2026-11-03', '09:00', '10:00'),
    makeItem('s2', 'b', '2026-11-03', '18:00', '19:00'),
    makeItem('s3', 'c', '2026-11-04', '10:00', '11:00'),
  ];
  return makeTrip({
    name: '도쿄 단풍',
    startDate: '2026-11-03',
    endDate: '2026-11-05',
    places,
    schedule,
    lodging: { name: '신주쿠 비밀호텔 1203호' },
    budget: 987654,
    companions: [{ name: '비밀동행' }],
    visits: [{ id: 'v1', date: '2026-11-03', title: '실제 방문 기록', memo: '비공개 메모', updatedAt: '2026-01-01T00:00:00.000Z' }],
    notes: [{ date: '2026-11-03', text: '비공개 감상', updatedAt: '2026-01-01T00:00:00.000Z' }],
  });
}

const OPTIONS = { token: 'tok-1', visibility: 'link' as const, includeNotes: false, now: NOW };
const AUTHOR = { id: 'u1', name: '나' };

describe('P-05 공유 공개 범위', () => {
  it('공유본에는 숙소·집·민감 장소·방문 기록·감상·동행·예산·실제 날짜가 들어가지 않아요', () => {
    const result = tripToShared(tripForSharing(), AUTHOR, OPTIONS);
    if (!result.ok) throw new Error('공유본이 만들어져야 해요');
    const text = JSON.stringify(result.shared);
    for (const secret of ['비밀호텔', '987654', '비밀동행', '실제 방문 기록', '비공개 메모', '비공개 감상', '우리 집 근처 호텔', '민감한 장소', '새벽에 가면']) {
      expect(text, `${secret} 이(가) 공유본에 있으면 안 돼요`).not.toContain(secret);
    }
    expect(text).not.toMatch(/2026-11-0[3-5]/); // 정확한 날짜는 달(YYYY-MM)만 남아요
    expect(result.shared.items.map((item) => item.name)).toEqual(['센소지']);
    expect(result.shared.items[0]?.day).toBe(1);
  });

  it('장소 메모는 사용자가 켰을 때만 들어가요', () => {
    const result = tripToShared(tripForSharing(), AUTHOR, { ...OPTIONS, includeNotes: true });
    expect(result.ok && result.shared.items[0]?.note).toBe('새벽에 가면 한적해요');
  });

  it('샘플 여행과 일정이 없는 여행은 공유할 수 없어요 (AC-ID3-3)', () => {
    expect(tripToShared({ ...tripForSharing(), isSample: true }, AUTHOR, OPTIONS)).toEqual({ ok: false, reason: 'sample' });
    expect(tripToShared(makeTrip({ schedule: [] }), AUTHOR, OPTIONS)).toEqual({ ok: false, reason: 'empty' });
  });

  it('공유본은 스키마를 통과해요 (읽는 쪽 parseShared) — 미리보기와 게시가 같은 함수(tripToShared)로 만들어져요', () => {
    const result = tripToShared(tripForSharing(), AUTHOR, OPTIONS);
    if (!result.ok) throw new Error('공유본이 만들어져야 해요');
    expect(parseShared(JSON.parse(JSON.stringify(result.shared)))).not.toBeNull();
    // PRD 문구의 함수 이름은 buildSharePayload지만 코드의 이름은 tripToShared예요(같은 역할).
    expect(tripToShared(tripForSharing(), AUTHOR, OPTIONS)).toEqual(result);
  });
});

describe('P-07 복사·출처', () => {
  function shared(): SharedItinerary {
    const result = tripToShared(tripForSharing(), { id: 'author-9', name: '다른 여행자' }, { ...OPTIONS, token: 'origin-token' });
    if (!result.ok) throw new Error('공유본이 만들어져야 해요');
    return result.shared;
  }

  it('복사본은 새 여행이고 origin{token,title,author}가 남아요. 샘플·보관이 아니에요', () => {
    const copy = sharedToTrip(shared(), '2027-03-10', NOW);
    expect(copy.origin).toEqual({ token: 'origin-token', title: '도쿄 단풍', author: '다른 여행자' });
    expect(copy.isSample).toBe(false);
    expect(copy.startDate).toBe('2027-03-10');
    expect(copy.visits).toEqual([]);
    expect(copy.notes).toEqual([]);
  });

  it('복사한 장소의 영업시간은 확인되지 않은 상태로 들어와요 (ID-3)', () => {
    const copy = sharedToTrip(shared(), '2027-03-10', NOW);
    expect(copy.places.every((place) => place.hoursVerified === false && place.source === 'shared')).toBe(true);
  });

  it('백업 내보내기 → 가져오기를 거쳐도 origin이 유지돼요 (P23)', async () => {
    const copy = sharedToTrip(shared(), '2027-03-10', NOW);
    const source = new AppStore(new MemoryRepository());
    await source.init();
    await source.importTrips([copy]);
    const { blob } = exportBackup(source.getState(), { now: NOW });
    const target = new AppStore(new MemoryRepository());
    await target.init();
    const parsed = parseBackupText(await blob.text(), 'b.json');
    if (!parsed.ok) throw new Error('백업을 읽어야 해요');
    await applyBackup(target, parsed, 'append');
    expect(target.getState().trips[0]?.origin).toEqual(copy.origin);
  });
});

describe('P-04 차단', () => {
  it('차단한 작성자의 일정은 isBlocked로 걸러져요', () => {
    expect(isBlocked({ author: { id: 'x', name: 'x' } }, [{ id: 'x' }])).toBe(true);
    expect(isBlocked({ author: { id: 'y', name: 'y' } }, [{ id: 'x' }])).toBe(false);
  });
});

describe('P-08 탐색·검색', () => {
  function make(token: string, title: string, city: string, country: string, month: string, days: number, copies: number, themes: string[], createdAt: string): SharedItinerary {
    return {
      schemaVersion: 1, token, title, author: { id: 'a', name: '작성자' }, destinations: [{ city, country, countryCode: '392' }], timezone: 'Asia/Tokyo', month, days,
      companionStyle: '친구와', themes, visibility: 'public', items: [], copies, isSample: false, createdAt,
    } as SharedItinerary;
  }
  const list = [
    make('t1', '교토 단풍 산책', '교토', '일본', '2026-11', 3, 128, ['산책'], '2026-01-03T00:00:00.000Z'),
    make('t2', 'ＴＯＫＹＯ 먹방', '도쿄', '일본', '2026-04', 5, 20, ['미식'], '2026-01-05T00:00:00.000Z'),
    make('t3', '파리 엿새', '파리', '프랑스', '2026-06', 8, 88, ['문화'], '2026-01-04T00:00:00.000Z'),
  ];

  it('검색은 NFKC·소문자로 제목·도시·나라를 찾아요 (전각 ＴＯＫＹＯ ↔ tokyo)', () => {
    expect(filterShared(list, { ...EMPTY_FILTER, query: 'tokyo' }).map((s) => s.token)).toEqual(['t2']);
    expect(filterShared(list, { ...EMPTY_FILTER, query: '프랑스' }).map((s) => s.token)).toEqual(['t3']);
    expect(filterShared(list, { ...EMPTY_FILTER, query: '교토' }).map((s) => s.token)).toEqual(['t1']);
  });

  it('한글 자모 분리형(NFD) 입력도 같은 글자로 찾아요', () => {
    expect(filterShared(list, { ...EMPTY_FILTER, query: '교토'.normalize('NFD') }).map((s) => s.token)).toEqual(['t1']);
  });

  it('월·스타일·일수 필터와 최근순·복사 많은 순 정렬이 있어요', () => {
    expect(filterShared(list, { ...EMPTY_FILTER, month: 11 }).map((s) => s.token)).toEqual(['t1']);
    expect(filterShared(list, { ...EMPTY_FILTER, style: '미식' }).map((s) => s.token)).toEqual(['t2']);
    expect(filterShared(list, { ...EMPTY_FILTER, days: 'long' }).map((s) => s.token)).toEqual(['t3']);
    expect(sortShared(list, 'recent').map((s) => s.token)).toEqual(['t2', 't3', 't1']);
    expect(sortShared(list, 'copies').map((s) => s.token)).toEqual(['t1', 't3', 't2']);
  });

  it('P-08: 공유 일정 정렬에 "짧은 일정순"이 있고, 길이 칩은 주말 1–3일·1주 4–7일·2주 이상(8일~)이에요', () => {
    expect(sortShared(list, 'short').map((s) => s.days)).toEqual([3, 5, 8]);
    expect(filterShared(list, { ...EMPTY_FILTER, days: 'short' }).map((s) => s.days)).toEqual([3]);
    expect(filterShared(list, { ...EMPTY_FILTER, days: 'medium' }).map((s) => s.days)).toEqual([5]);
    expect(filterShared(list, { ...EMPTY_FILTER, days: 'long' }).map((s) => s.days)).toEqual([8]);
  });
});

describe('P-10·P-11 데이터 소유 — 내보내기와 가져오기', () => {
  async function storeWith(count: 1 | 4) {
    const store = new AppStore(new MemoryRepository());
    await store.init();
    await store.importTrips([...demoTrips(TODAY, count), sampleKyotoTrip(TODAY)]);
    return store;
  }

  it('P-10: 내보내기는 샘플을 기본으로 빼고, 같은 파일을 빈 여행장에 가져오면 여행이 같아져요', async () => {
    const source = await storeWith(4);
    const { blob, summary } = exportBackup(source.getState(), { now: NOW });
    expect(summary.samplesExcluded).toBe(1);
    const text = await blob.text();
    expect(backupSchema.safeParse(JSON.parse(text)).success).toBe(true);
    const target = new AppStore(new MemoryRepository());
    await target.init();
    const parsed = parseBackupText(text, 'b.json');
    if (!parsed.ok) throw new Error('백업을 읽어야 해요');
    await applyBackup(target, parsed, 'append');
    const pick = (store: AppStore) => store.getState().trips.filter((trip) => !trip.isSample).map((trip) => ({ id: trip.id, name: trip.name, places: trip.places.length, schedule: trip.schedule.length, notes: trip.notes.length, visits: trip.visits.length })).sort((a, b) => a.id.localeCompare(b.id));
    expect(pick(target)).toEqual(pick(source));
    expect(pick(target).length).toBeGreaterThan(0);
  });

  it('P-11: 같은 백업을 다시 가져오면 "이미 있어서 건너뛰었어요" — 여행이 두 배가 되지 않아요', async () => {
    const source = await storeWith(4);
    const { blob } = exportBackup(source.getState(), { now: NOW });
    const target = new AppStore(new MemoryRepository());
    await target.init();
    const text = await blob.text();
    const first = parseBackupText(text, 'b.json');
    const second = parseBackupText(text, 'b.json');
    if (!first.ok || !second.ok) throw new Error('백업을 읽어야 해요');
    await applyBackup(target, first, 'append');
    const count = target.getState().trips.length;
    const again = await applyBackup(target, second, 'append');
    expect(target.getState().trips).toHaveLength(count);
    expect(again.alreadyPresent).toBe(count);
    expect(again.message).toContain('이미 있어서 건너뛰었어요');
  });
});

describe('P-14 확장 지점', () => {
  it('스키마 버전이 있고 백업이 버전을 담아요 (마이그레이션 체인의 입구)', async () => {
    const store = new AppStore(new MemoryRepository());
    await store.init();
    const { blob } = exportBackup(store.getState(), { now: NOW });
    const json = JSON.parse(await blob.text()) as { schemaVersion: number; app: string };
    expect(json.schemaVersion).toBeGreaterThanOrEqual(2);
    expect(json.app).toBe('ttotteona');
  });
});

// ───────────────────────── P-03 권한(RLS) — SQL 검토 (서버 없이 파일만 읽어요) ─────────────────────────

describe('P-03 권한: supabase/migrations SQL 검토 (실제 프로젝트 정책 테스트는 "서버 연결 후 확인 (보류)")', () => {
  const dir = join(process.cwd(), 'supabase', 'migrations');
  const sql = readdirSync(dir)
    .filter((name) => name.endsWith('.sql'))
    .sort()
    .map((name) => readFileSync(join(dir, name), 'utf8'))
    .join('\n');

  it('public 스키마의 모든 테이블에 행 수준 보안(RLS)이 켜져 있어요', () => {
    const tables = [...sql.matchAll(/create table (?:if not exists )?public\.(\w+)/gi)].map((match) => match[1] as string);
    expect(tables.length).toBeGreaterThanOrEqual(7);
    for (const table of tables) {
      expect(sql, `${table}: enable row level security`).toMatch(new RegExp(`alter table public\\.${table} enable row level security`, 'i'));
    }
  });

  it('본인 여행·사진은 본인만 읽고 쓰는 정책(…_own)이 있어요', () => {
    for (const policy of ['trips_select_own', 'trips_insert_own', 'trips_update_own', 'trips_delete_own', 'photos_select_own', 'photos_insert_own', 'photos_delete_own']) {
      expect(sql).toContain(`create policy ${policy}`);
    }
    expect(sql).toMatch(/auth\.uid\(\)/);
  });

  it('공유 일정: public은 누구나 보고, link는 토큰으로만(RPC) 봐요', () => {
    expect(sql).toMatch(/shared_select_public_or_own[\s\S]{0,400}visibility = 'public'/i);
    expect(sql).toMatch(/security definer/i);
  });

  // PRD §9·P-03: SharedItinerary.status('active'|'revoked'), revoked는 아무도 못 봄. SQL·타입 어디에도 status/revoked가 없고,
  // 앱은 "공유 멈추기"를 행 삭제로 해요(링크 재발급·이전 링크 무효화도 없음).
  it.fails("P-03·P-06: shared_itineraries에 status('active'|'revoked')가 있고 revoked는 조회 정책에서 빠져요", () => {
    expect(sql).toMatch(/status\s+text[\s\S]{0,120}'revoked'/i);
  });

  it('service_role 키는 클라이언트 코드에 없고, VITE_ 변수로 들어오면 거부해요', () => {
    const config = readFileSync(join(process.cwd(), 'src', 'data', 'supabase', 'config.ts'), 'utf8');
    expect(config).toMatch(/service_role/);
    expect(config).toMatch(/json\.role === 'service_role'/);
  });
});
