/**
 * 다꾸 다이어리의 순수 함수: 자동 배치 · 저장한 꾸미기를 지금 여행에 맞추기 · 옮기기와 글 비키기 · 분위기 · 합치기.
 */
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { reconcileTrip } from '@/data/supabase/sync';
import { eachDate } from '@/domain/date';
import { mergeTrips } from '@/domain/merge';
import { type DecorItem, type DiaryDecor, LIMITS, type PhotoMeta, type Trip, diaryDecorSchema, tripSchema, visitSchema } from '@/domain/types';
import { type EditContext, applyMood, avoidText, clampItem, moveItem, placeNew, resizeItem, settleAll, shuffleStickers, spreadX, stepItem } from '@/features/diary/scrap/edit';
import { EMPTY_PHOTO, PAGE_H, PAGE_W, RIGHT_X, autoLook, autoStickers, capItems, cardPhotos, cardShape, daysPerPage, memoFit, memoText, ownCover, pageCount, resolveLook, stuckPhotos } from '@/features/diary/scrap/layout';
import { COVERS, ENABLED_MOODS, MEMOS, MOODS, PAPERS, STICKERS, STICKER_GROUPS, TAPES, autoCover, coverId, isTape, memoId, slotsFor, themeOf } from '@/features/diary/scrap/materials';
import { makeItem, makePhoto, makePlace, makeTrip } from '../helpers/factories';

const STAMP = '2026-11-23T00:00:00.000Z';
const LATER = '2026-11-24T00:00:00.000Z';
const kyoto = (over: Partial<Trip> = {}): Trip =>
  makeTrip({ id: 'kyoto', name: '교토', startDate: '2026-11-19', endDate: '2026-11-22', cover: undefined, destinations: [{ city: '교토', country: '일본', countryCode: '392' }], notes: [{ date: '2026-11-19', text: '단풍이 오래 기억에 남을 것 같아요.', updatedAt: STAMP }], places: [], schedule: [], visits: [], ...over });
const photos = (count: number): PhotoMeta[] => Array.from({ length: count }, (_, index) => makePhoto(`p${index}`, 'kyoto', { date: '2026-11-19', takenAt: `2026-11-19T0${index}:00:00` }));
const ctxOf = (trip: Trip, own: readonly PhotoMeta[] = [], k = 1): EditContext => ({ memo: (date) => memoText(trip, own, date), scale: { k, text: 1 } });
const memos = (items: readonly DecorItem[]) => items.filter((item) => item.k === 'memo');
const decorOf = (trip: Trip, own: readonly PhotoMeta[] = [], over: Partial<DiaryDecor> = {}): DiaryDecor => ({ ...autoLook(trip, own), updatedAt: STAMP, ...over });

describe('재료', () => {
  it('몽글은 재료까지 들어 있지만 아직 고를 수 없어요 (소유자 결정 2026-12-22)', () => {
    expect(MOODS.map((mood) => mood.id)).toEqual(['glass', 'sea', 'mong', 'vint', 'kit']);
    expect(ENABLED_MOODS.map((mood) => mood.name)).toEqual(['유리', '바다', '빈티지', '키치']);
    expect(COVERS.filter((cover) => cover.enabled).map((cover) => cover.id)).not.toContain('mong');
    expect([...MEMOS, ...TAPES].filter((id) => id.startsWith('mong'))).toEqual([]);
    expect(STICKER_GROUPS.flatMap((group) => group.items)).not.toContain('ribbon');
    // 이미 저장된 몽글 재료는 그대로 그려요
    expect(isTape('mong0')).toBe(true);
    expect(memoId('mong2')).toBe('mong2');
    expect(coverId('mong')).toBe('mong');
  });

  it('모든 스티커 그림 파일이 있고, 재료마다 낮 색이 있어요', () => {
    for (const id of Object.keys(STICKERS)) expect(existsSync(`public/img/stickers/${id}.webp`), id).toBe(true);
    const css = readFileSync('src/features/diary/scrap/scrap.module.css', 'utf8');
    for (const mood of MOODS) {
      for (const id of mood.memos) expect(css).toContain(`[data-memo='${id}']`);
      for (const id of mood.tapes) expect(css).toContain(`[data-tape='${id}']`);
    }
    for (const cover of COVERS) expect(css).toContain(`[data-cover='${cover.id}']`);
    for (const paper of PAPERS.filter((item) => item.id !== 'plain')) expect(css).toContain(`[data-paper='${paper.id}']`);
  });

  it('여행지로 스티커 묶음을 고르고, 표지는 같은 여행이면 늘 같아요', () => {
    expect(themeOf([{ city: '교토', countryCode: '392' }])).toBe('japan');
    expect(themeOf([{ city: '오키나와', countryCode: '392' }])).toBe('beach');
    expect(themeOf([{ city: '파리', countryCode: '250' }])).toBe('city');
    expect(autoCover(kyoto())).toBe('glass');
    expect(autoCover(kyoto(), 'sea')).toBe(autoCover(kyoto(), 'sea'));
    expect(autoCover(kyoto(), 'sea')).not.toBe('glass');
    for (const theme of ['japan', 'beach', 'city'] as const) for (const mood of MOODS) for (const id of Object.values(slotsFor(mood.id, theme))) expect(STICKERS[id], id).toBeDefined();
  });
});

describe('유리 분위기 (기본, 소유자 결정 2026-12-22)', () => {
  it('꾸미지 않은 다이어리는 유리로 열리고, 사진과 메모지가 반듯해요', () => {
    const look = autoLook(kyoto(), photos(3));
    expect(look).toMatchObject({ mood: 'glass', cover: 'glass', paper: 'glass' });
    expect(look.items.filter((item) => item.k === 'photo' || item.k === 'memo').every((item) => item.r === 0)).toBe(true);
    expect(memos(look.items).map((item) => item.v)).toEqual(['glass0', 'glass1', 'glass2', 'glass3']);
  });

  it('이미 꾸민 다이어리와 자동 배치로 저장된 다이어리는 저장한 분위기 그대로예요', () => {
    const sea = autoLook(kyoto(), [], { mood: 'sea' });
    expect(resolveLook(kyoto({ decor: { ...sea, updatedAt: STAMP } }), [])).toMatchObject({ mood: 'sea', cover: sea.cover, paper: 'grid' });
    expect(resolveLook(kyoto({ decor: { ...sea, items: [], auto: true, updatedAt: STAMP } }), []).items).toEqual(sea.items);
  });

  it('종이 분위기로 갔다 와도 옮긴 조각의 자리는 그대로고, 기울기만 분위기를 따라요', () => {
    const trip = kyoto();
    const glass = autoLook(trip, photos(2));
    const [second, third] = ['m-2026-11-20', 'm-2026-11-22'];
    const moved = { ...glass, items: glass.items.map((item) => (item.id === third ? { ...item, x: item.x - 20 } : item)) };
    const sea = applyMood(moved, 'sea', trip, ctxOf(trip));
    const find = (items: readonly DecorItem[], id: string) => items.find((item) => item.id === id) as DecorItem;
    expect(find(sea.items, second).r).toBe(-1);
    // 내가 옮긴 메모지는 건드리지 않아요
    expect(find(sea.items, third)).toMatchObject({ x: find(moved.items, third).x, r: 0 });
    // 직접 돌린 메모지는 유리로 가도, 유리를 다시 눌러도 그대로예요
    const turned = { ...sea, items: sea.items.map((item) => (item.id === second ? { ...item, r: 12 } : item)) };
    const kept = applyMood(turned, 'glass', trip, ctxOf(trip));
    expect(find(kept.items, second).r).toBe(12);
    expect(find(applyMood(kept, 'glass', trip, ctxOf(trip)).items, second).r).toBe(12);
    const back = applyMood(sea, 'glass', trip, ctxOf(trip));
    expect(back).toMatchObject({ mood: 'glass', cover: 'glass', paper: 'glass' });
    expect(back.items.filter((item) => item.k === 'photo' || item.k === 'memo').every((item) => item.r === 0)).toBe(true);
  });
});

describe('표지 그림', () => {
  it('복사해 온 일정의 표지는 내 사진처럼 쓰지 않아요', () => {
    const cover = 'asset:/img/kyoto-a.webp';
    expect(ownCover(kyoto({ cover }))).toBe(cover);
    expect(ownCover(kyoto({ cover, origin: { token: 't1', title: '교토', author: '민수' } }))).toBeUndefined();
  });
  it('사진 장의 사진도 모두 분위기를 따라 기울어요', () => {
    const trip = kyoto({ endDate: '2026-11-19' });
    const glass = autoLook(trip, photos(8));
    const album = glass.items.filter((item) => /^p-[234]$/.test(item.id));
    expect(album).toHaveLength(3);
    const sea = applyMood(glass, 'sea', trip, ctxOf(trip));
    for (const { id } of album) expect(sea.items.find((item) => item.id === id)?.r).not.toBe(0);
  });
});

describe('자동 배치', () => {
  it('모든 날에 메모지가 한 장씩, 늘 짝수 장이고, 조각이 종이 안에 있어요', () => {
    for (let days = 1; days <= 14; days += 1) {
      const endDate = `2026-11-${String(days).padStart(2, '0')}`;
      const trip = kyoto({ startDate: '2026-11-01', endDate });
      const look = autoLook(trip, []);
      expect(memos(look.items).map((item) => item.ref)).toEqual(eachDate('2026-11-01', endDate));
      expect(pageCount(look) % 2).toBe(0);
      expect(new Set(look.items.map((item) => item.id)).size).toBe(look.items.length);
      expect(look.items.length).toBeLessThanOrEqual(LIMITS.maxDecorItems);
      for (const item of look.items) {
        expect(item.x).toBeGreaterThanOrEqual(0);
        expect(item.y).toBeGreaterThanOrEqual(0);
        expect(item.x + item.w).toBeLessThanOrEqual(PAGE_W);
        // 맨 아래 글자 스티커는 종이 끝에 살짝 걸쳐요
        expect(item.y + item.h).toBeLessThanOrEqual(PAGE_H + 8);
      }
    }
  });

  it('한 장에 사흘까지, 늘 짝수 장에 고르게 나눠요', () => {
    expect([1, 2, 4, 5, 7, 8, 11].map(daysPerPage)).toEqual([[1], [1, 1], [1, 3], [1, 2, 1, 1], [1, 2, 2, 2], [1, 3, 2, 2], [1, 2, 2, 2, 2, 2]]);
  });

  it('하루 칸에 그날 사진이 찍은 순서로 들어가요. 따로 붙인 사진은 되풀이하지 않고, 파일이 없는 사진은 빼요', () => {
    const own = [...photos(3), makePhoto('next', 'kyoto', { date: '2026-11-20' }), makePhoto('gone', 'kyoto', { date: '2026-11-20', fileMissing: true })];
    const first = memoText(kyoto(), own, '2026-11-19');
    expect(first.photos).toEqual(['p0', 'p1', 'p2']);
    expect(memoText(kyoto(), own, '2026-11-20').photos).toEqual(['next']);
    const look = autoLook(kyoto(), own);
    expect(look.items.some((item) => item.k === 'photo')).toBe(false);
    expect(cardPhotos(first, stuckPhotos(look))).toEqual(['p0', 'p1', 'p2']);
    expect(cardPhotos(first, new Set(['p0']))).toEqual(['p1', 'p2']);
    // 모두 따로 붙인 날은 사진 칸이 없고, 사진이 없는 날은 빈 칸이 있어요
    expect(cardPhotos(first, new Set(first.photos))).toBeNull();
    expect(cardPhotos(memoText(kyoto(), own, '2026-11-21'), new Set())).toEqual([]);
  });

  it('하루짜리 여행은 둘째 장에 나머지 사진을 꽉 채워요', () => {
    const day = kyoto({ endDate: '2026-11-19' });
    const refs = (own: PhotoMeta[]) => autoLook(day, own).items.filter((item) => item.k === 'photo').map((item) => item.ref);
    expect(refs(photos(2)).every((ref) => ref.startsWith(EMPTY_PHOTO))).toBe(true);
    expect(refs(photos(5))).toEqual(['p3', 'p4']);
  });

  it('사진과 글이 메모지 안에서 겹치지 않고, 줄인 메모지는 글만 보여요', () => {
    const memo = { ...memoText(kyoto(), photos(1), '2026-11-19'), text: '긴 감상이에요. '.repeat(20), places: '산넨자카' };
    for (const text of [1, 1.25]) {
      for (const item of memos(autoLook(kyoto({ endDate: '2026-11-26' }), []).items)) {
        const scale = { k: 0.84, text };
        const { photo, text: words, lines, kind } = memoFit(item, memo, { font: 'clean', size: 0 }, scale, true);
        if (!photo) throw new Error('no photo');
        expect(lines).toBeGreaterThanOrEqual(2);
        expect(kind === 'side' ? photo.x + photo.w <= words.x : photo.y + photo.h <= words.y).toBe(true);
        expect(photo.y + photo.h).toBeLessThanOrEqual(item.h * scale.k);
        expect(words.x + words.w).toBeLessThanOrEqual(item.w * scale.k);
      }
    }
    expect(cardShape({ w: 150, h: 80 }, true, { k: 1, text: 1 }).kind).toBe('text');
  });

  it('어떤 분위기든 스티커는 자동으로 붙지 않아요. "알아서 꾸미기"를 눌러야 붙어요 (소유자 결정 2026-12-22)', () => {
    const stickers = (items: readonly DecorItem[]) => items.filter((item) => item.k === 'sticker');
    for (const endDate of ['2026-11-19', '2026-11-22', '2026-11-23', '2026-11-28']) {
      const trip = kyoto({ endDate });
      for (const mood of MOODS) {
        const look = autoLook(trip, photos(8), { mood: mood.id });
        expect(stickers(look.items)).toEqual([]);
        expect(stickers(applyMood(look, 'kit', trip, ctxOf(trip)).items)).toEqual([]);
        expect(stickers(shuffleStickers(look, trip, ctxOf(trip), () => 0.3).items).length).toBeGreaterThan(4);
      }
    }
  });

  it('분위기를 바꿔도 직접 붙인 스티커는 그대로예요', () => {
    const trip = kyoto();
    const mine: DecorItem = { id: 'mine', k: 'sticker', ref: 'cat', p: 0, x: 262, y: 96, w: 72, h: 72, r: 4 };
    const look = autoLook(trip, []);
    expect(applyMood({ ...look, items: [...look.items, mine] }, 'vint', trip, ctxOf(trip)).items).toContainEqual(mine);
  });

  it('메모지가 며칠이든 모든 장을 위에서 아래까지 채워요', () => {
    for (const endDate of ['2026-11-20', '2026-11-21', '2026-11-22', '2026-11-23', '2026-11-26']) {
      const look = autoLook(kyoto({ endDate }), []);
      expect(memos(look.items).every((item) => item.w === 302)).toBe(true);
      for (let p = 0; p < pageCount(look); p += 1) expect(Math.max(...memos(look.items).filter((item) => item.p === p).map((item) => item.y + item.h)), `${endDate} ${p}`).toBe(506);
    }
  });

  it('긴 여행에서 알아서 꾸며도 이어진 장에 같은 그림 스티커가 되풀이되지 않아요', () => {
    const look = { items: autoStickers('glass', 'japan', 10) };
    const on = (p: number) => look.items.filter((item) => item.k === 'sticker' && item.p === p && !item.ref.startsWith('w-')).map((item) => item.ref);
    expect(on(1).filter((ref) => on(2).includes(ref))).toEqual([]);
  });

  it('메모지에는 다녀온 곳만 적고, 계획만 한 곳은 적지 않아요', () => {
    const trip = kyoto({ places: [makePlace('a', { name: '계획만 한 곳' })], schedule: [makeItem('s', 'a', '2026-11-19', '09:00', '10:00')], visits: [visitSchema.parse({ id: 'v', date: '2026-11-19', title: '기요미즈데라', updatedAt: STAMP })] });
    expect(memoText(trip, [], '2026-11-19')).toMatchObject({ day: '1일 차', date: '11.19', weekday: '목', places: '기요미즈데라' });
  });
});

describe('아주 긴 여행 (여행은 120일까지)', () => {
  const long = kyoto({ startDate: '2026-01-01', endDate: '2026-04-30' });
  const savable = (look: object) => diaryDecorSchema.safeParse({ ...look, updatedAt: STAMP }).success;

  it('자동 배치·분위기·알아서 꾸미기를 해도 저장할 수 있는 모양이고, 메모지는 모두 남아요', () => {
    const look = autoLook(long, photos(5));
    expect(savable(look)).toBe(true);
    const crowded = { ...look, items: [...look.items, ...Array.from({ length: LIMITS.maxDecorItems - look.items.length }, (_, index): DecorItem => ({ id: `x${index}`, k: 'photo', ref: `far${index}`, p: 0, x: 0, y: 0, w: 60, h: 60, r: 0 }))] };
    for (const next of [applyMood(crowded, 'kit', long, ctxOf(long)), shuffleStickers(crowded, long, ctxOf(long), () => 0.5)]) {
      expect(savable(next)).toBe(true);
      expect(memos(next.items)).toHaveLength(120);
    }
    expect(capItems(look.items)).toEqual(look.items);
  });

  it('꾸민 뒤 여행이 길어져도 저장할 수 있어요', () => {
    const saved = decorOf(kyoto());
    const full = { ...saved, items: [...saved.items, ...Array.from({ length: LIMITS.maxDecorItems - saved.items.length }, (_, index): DecorItem => ({ id: `x${index}`, k: 'sticker', ref: 'cat', p: 79, x: 0, y: 0, w: 60, h: 60, r: 0 }))] };
    const look = resolveLook({ ...long, decor: full }, []);
    expect(savable(look)).toBe(true);
    expect(memos(look.items)).toHaveLength(120);
  });
});

describe('저장한 꾸미기를 지금 여행에 맞추기', () => {
  it('여행을 다른 날로 옮기면 메모지가 꾸민 자리 그대로 새 날을 이어받아요', () => {
    const saved = decorOf(kyoto());
    const look = resolveLook(kyoto({ startDate: '2027-01-10', endDate: '2027-01-13', decor: saved }), []);
    expect(memos(look.items).map((item) => item.ref)).toEqual(eachDate('2027-01-10', '2027-01-13'));
    expect(memos(look.items).map(({ p, x, y }) => ({ p, x, y }))).toEqual(memos(saved.items).map(({ p, x, y }) => ({ p, x, y })));
    expect(pageCount(look)).toBe(2);
  });

  it('기간이 늘면 새 날의 메모지를 뒷장에 더하고, 줄면 빠진 날만 빼요', () => {
    const saved = decorOf(kyoto());
    const longer = resolveLook(kyoto({ endDate: '2026-11-24', decor: saved }), []);
    expect(memos(longer.items).map((item) => item.ref).sort()).toEqual(eachDate('2026-11-19', '2026-11-24'));
    expect(memos(longer.items).find((item) => item.ref === '2026-11-23')?.p).toBe(2);
    const shorter = resolveLook(kyoto({ endDate: '2026-11-20', decor: saved }), []);
    expect(memos(shorter.items).map((item) => item.ref)).toEqual(['2026-11-19', '2026-11-20']);
    expect(shorter.items.filter((item) => item.k === 'sticker')).toEqual(saved.items.filter((item) => item.k === 'sticker'));
  });

  it('빈 사진 자리는 새 사진으로 채우고, 이 기기에 없는 사진·모르는 재료는 지우지 않아요', () => {
    const auto = decorOf(kyoto());
    const spot: DecorItem = { id: 'e', k: 'photo', ref: EMPTY_PHOTO, p: 0, x: 1, y: 1, w: 90, h: 90, r: 0 };
    const saved = { ...auto, items: [...auto.items, spot, { ...spot, id: 'e2', ref: `${EMPTY_PHOTO}2` }] };
    const strange: DecorItem = { id: 'x', k: 'sticker', ref: 'from-the-future', p: 0, x: 1, y: 1, w: 50, h: 50, r: 0 };
    const gone: DecorItem = { id: 'g', k: 'photo', ref: 'other-device', p: 0, x: 1, y: 1, w: 50, h: 50, r: 0 };
    const look = resolveLook(kyoto({ decor: { ...saved, items: [...saved.items, strange, gone] } }), photos(2));
    expect(look.items.filter((item) => item.k === 'photo').map((item) => item.ref)).toEqual(['p0', 'p1', 'other-device']);
    expect(look.items).toContainEqual(strange);
  });

  it('처음 꾸민 것을 되돌린 뒤(auto)에는 다시 자동 배치예요', () => {
    const trip = kyoto({ decor: { ...decorOf(kyoto()), auto: true, items: [] } });
    expect(resolveLook(trip, []).items).toEqual(autoLook(kyoto(), []).items);
  });

  it('여행 저장 모양: 모르는 값은 버리지 않고, 망가진 꾸미기는 여행을 막지 않아요', () => {
    const trip = kyoto({ decor: decorOf(kyoto()) });
    expect(tripSchema.parse(trip).decor).toEqual(trip.decor);
    expect(tripSchema.parse({ ...trip, decor: { mood: 3 } }).decor).toBeUndefined();
    expect(tripSchema.parse(kyoto()).decor).toBeUndefined();
  });
});

describe('옮기기와 글 비키기', () => {
  const trip = kyoto();
  const sticker = (over: Partial<DecorItem> = {}): DecorItem => ({ id: 's', k: 'sticker', ref: 'cat', p: 0, x: 0, y: 0, w: 72, h: 72, r: 0, ...over });

  it('가운데가 종이 밖으로 나가지 않아요', () => {
    const out = clampItem(sticker({ x: 900, y: -300 }));
    expect(out.x + 36).toBeLessThanOrEqual(PAGE_W);
    expect(out.y + 36).toBeGreaterThanOrEqual(0);
  });

  it('펼친 두 장 사이를 넘기면 다른 장에 붙어요', () => {
    expect(moveItem(sticker(), RIGHT_X + 40, 100, 2, false)).toMatchObject({ p: 3, x: 40, y: 100 });
    expect(moveItem(sticker({ p: 3 }), 40, 100, 2, false)).toMatchObject({ p: 2, x: 40 });
    expect(moveItem(sticker({ p: 1 }), 340, 100, 1, true)).toMatchObject({ p: 1, x: 340 });
  });

  it('어디에 놓아도 스티커가 메모지의 글을 가리지 않아요', () => {
    const look = autoLook(trip, []);
    const ctx = ctxOf(trip);
    const memo = memos(look.items)[0] as DecorItem;
    const { zone } = memoFit(memo, ctx.memo(memo.ref), look, ctx.scale, true);
    for (let x = 0; x < 300; x += 30) {
      for (let y = 340; y < 470; y += 15) {
        const at = avoidText(clampItem(sticker({ x, y })), look, ctx);
        const inside = at.x + 36 > memo.x + 40 && at.x + 36 < memo.x + memo.w - 60 && at.y + 36 > memo.y + zone.t + 10 && at.y + 36 < memo.y + zone.b - 10;
        expect(inside, `${x},${y} → ${at.x},${at.y}`).toBe(false);
      }
    }
    expect(settleAll(settleAll(look, ctx), ctx)).toEqual(settleAll(look, ctx));
  });

  it('새 스티커도 글을 비켜 종이 안에 붙어요', () => {
    const look = autoLook(trip, []);
    const { x: _x, y: _y, ...fresh } = sticker();
    void [_x, _y];
    const at = placeNew(fresh, look, ctxOf(trip));
    expect(clampItem(at)).toEqual(at);
    expect(avoidText(at, look, ctxOf(trip))).toEqual(at);
  });

  it('방향키로 옮기면 메모지 글 앞에서 막히지 않고 건너편으로 가요. 끝에서는 멈춰요', () => {
    const look = autoLook(trip, []);
    const ctx = ctxOf(trip);
    let at = sticker({ p: 1, x: 200, y: 110 });
    for (let press = 0; press < 80; press += 1) at = stepItem(at, 0, 6, look, ctx, 1, true) ?? at;
    expect(at.y).toBeGreaterThan(440);
    expect(stepItem(at, 0, 6, look, ctx, 1, true)).toBeNull();
    let side = sticker({ x: 200, y: 240 });
    for (let press = 0; press < 40; press += 1) side = stepItem(side, 24, 0, look, ctx, 0, false) ?? side;
    expect(side.p).toBe(1);
    expect(spreadX(side, 0)).toBeGreaterThan(RIGHT_X + 250);
  });

  it('크기는 한계 안에서, 메모지는 조금만 기울어요. 가운데는 그대로예요', () => {
    expect(resizeItem(sticker(), 100, 0).w).toBe(190);
    expect(resizeItem(sticker(), 0.01, 0).w).toBe(30);
    expect(resizeItem(sticker(), 1, 270).r).toBe(-90);
    const memo = memos(autoLook(trip, []).items)[0] as DecorItem;
    expect(resizeItem(memo, 1, 80).r).toBe(12);
    const bigger = resizeItem(sticker({ x: 100, y: 100 }), 1.5, 0);
    expect(bigger.x + bigger.w / 2).toBeCloseTo(136, 0);
  });

  it('분위기를 바꿔도 사진과 메모지 자리는 그대로, 표지·속지·스티커만 바뀌어요', () => {
    const look = autoLook(trip, photos(2), { mood: 'sea' });
    const next = applyMood(look, 'vint', trip, ctxOf(trip));
    const spots = (items: readonly DecorItem[]) => items.filter((item) => item.k === 'photo' || item.k === 'memo').map(({ id, ref, p, x, y, w, h, r }) => ({ id, ref, p, x, y, w, h, r }));
    expect(spots(next.items)).toEqual(spots(look.items));
    expect(next).toMatchObject({ mood: 'vint', cover: 'vint', paper: 'cream' });
    expect(memos(next.items).every((item) => item.v?.startsWith('vint'))).toBe(true);
    const shuffled = shuffleStickers(next, trip, ctxOf(trip), () => 0.3);
    expect(spots(shuffled.items)).toEqual(spots(look.items));
  });
});

describe('다른 기기와 합치기', () => {
  const mine = decorOf(kyoto(), [], { mood: 'vint' });
  const theirs = decorOf(kyoto(), [], { mood: 'kit', updatedAt: LATER });

  it('나중에 꾸민 쪽을 통째로 쓰고, 어느 쪽에서 합쳐도 같아요', () => {
    const a = kyoto({ decor: mine, updatedAt: LATER });
    const b = kyoto({ decor: theirs, updatedAt: STAMP });
    expect(mergeTrips(a, b).trip.decor?.mood).toBe('kit');
    expect(mergeTrips(b, a).trip.decor?.mood).toBe('kit');
  });

  it('꾸미기를 모르는 옛 버전이 여행을 고쳐 올려도 꾸미기가 사라지지 않아요', () => {
    const local = kyoto({ decor: mine });
    expect(mergeTrips(local, kyoto({ name: '새 이름', updatedAt: LATER })).trip).toMatchObject({ name: '새 이름', decor: { mood: 'vint' } });
    const old = kyoto({ name: '새 이름', updatedAt: LATER });
    const decision = reconcileTrip({ trip: local, remoteRev: 1 } as never, local, { id: 'kyoto', rev: 2, trip: old, deleted: false, updatedAt: LATER, role: 'owner' } as never);
    expect(decision).toMatchObject({ action: 'merge', trip: { name: '새 이름', decor: { mood: 'vint' } } });
  });

  it('옛 버전일 때 받아 둔 여행에 꾸미기가 빠져 있으면, 새 버전이 된 뒤 서버의 꾸미기를 채워요', () => {
    const bare = kyoto();
    const remote = { id: 'kyoto', rev: 7, trip: kyoto({ decor: mine }), deleted: false, updatedAt: STAMP, role: 'owner' } as never;
    const base = { trip: bare, remoteRev: 7 } as never;
    expect(reconcileTrip(base, bare, remote)).toMatchObject({ action: 'pull' });
    expect(reconcileTrip(base, { ...bare, name: '새 이름', rev: bare.rev + 1, updatedAt: LATER }, remote)).toMatchObject({ action: 'push', trip: { name: '새 이름', decor: { mood: 'vint' } } });
    // 다 맞춘 뒤에는 할 일이 없어요
    const synced = kyoto({ decor: mine });
    expect(reconcileTrip({ trip: synced, remoteRev: 7 } as never, synced, remote).action).toBe('none');
  });
});
