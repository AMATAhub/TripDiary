/**
 * 위치 정보가 없는 사진이 많을 때의 안내 (AC-PL-3 표시·4·5·6).
 * - 부품: 머리 문구("모두"/"n장 중 k장"), 원인별 줄(0장 숨김·많은 것 먼저), 새 여행 + GPS 0장이면 여행지 직접 고르기, 닫기.
 * - 사진 흐름 미리보기와 사진 가져오기 검토 단계에 같은 기준으로 보이고, 버튼·저장 장수는 그대로예요.
 * 사진 어댑터는 가짜(파일 이름 → 촬영 정보)로 바꿔요. 실제 파일을 읽지 않아요.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { StoreProvider } from '@/data/hooks';
import { MemoryRepository } from '@/data/memoryRepository';
import { AppStore } from '@/data/store';
import type { PhotoFacts } from '@/domain/photoMatch';
import type { Trip } from '@/domain/types';
import { ImportDialog } from '@/features/diary/import/ImportDialog';
import { HOW_TO_STEPS, HOW_TO_SUMMARY } from '@/features/photocheck/HowToLocation';
import { LocationNotice, NOTICE_CAMERA_CHECK, NOTICE_CONTINUE, NOTICE_CONTINUE_IMPORT, NOTICE_DISMISSED, NOTICE_NEW_TRIP } from '@/features/photocheck/LocationNotice';
import type { LocationSummary } from '@/features/photocheck/locationSummary';
import PhotoFlowScreen from '@/features/photoflow/PhotoFlowScreen';
import type { AnalyseResult } from '@/platform/photos';
import { makeTrip } from '../helpers/factories';

const fake = vi.hoisted(() => ({
  /** 비교를 붙잡아 두는 약속 (없으면 바로 끝나요) */
  comparing: undefined as Promise<void> | undefined,
  facts: new Map<string, PhotoFacts>(),
  picked: [] as File[],
  analyse: 0,
  render: 0,
}));

vi.mock('@/platform/photos', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/platform/photos')>();
  return {
    ...actual,
    yieldToUi: async () => undefined,
    photoPlatform: {
      kind: 'web',
      maxBatch: 500,
      pick: async () => fake.picked,
      analyse: async (file: File): Promise<AnalyseResult> => {
        fake.analyse += 1;
        if (file.name.endsWith('.heic')) return { ok: false, failure: { fileName: file.name, problem: 'heic', message: 'HEIC 사진은 아직 열 수 없어요.' } };
        return {
          ok: true,
          photo: { file, fileName: file.name, size: file.size, format: 'jpeg', hash: `hash-${file.name}`, facts: fake.facts.get(file.name) ?? {}, preview: new Blob(['p']), width: 40, height: 30 },
        };
      },
      render: async () => {
        fake.render += 1;
        return { full: new Blob(['full']), thumb: new Blob(['t']), width: 40, height: 30 };
      },
    },
  };
});

vi.mock('@/platform/photoLook', () => ({ photoLook: async () => { await fake.comparing; return undefined; } }));

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  // jsdom에는 blob 주소가 없어요
  URL.createObjectURL = vi.fn(() => 'blob:fake');
  URL.revokeObjectURL = vi.fn();
  // jsdom의 <dialog>는 showModal이 없을 수 있어요
  const proto = HTMLDialogElement.prototype as HTMLDialogElement & { showModal?: () => void };
  if (typeof proto.showModal !== 'function') {
    proto.showModal = function showModal(this: HTMLDialogElement) {
      this.setAttribute('open', '');
    };
    proto.close = function close(this: HTMLDialogElement) {
      this.removeAttribute('open');
    };
  }
});
afterEach(cleanup);

// ───────────────────────── 사진 만들기 ─────────────────────────

type Kind = 'none' | 'time-only' | 'located';
const TRIP_DAY = '2026-11-21';

/** 같은 날 한 시간 간격으로 찍은 사진 (위치 있는 사진은 도쿄 근처) */
function photos(spec: Partial<Record<Kind, number>>, device?: string): File[] {
  const files: File[] = [];
  let index = 0;
  for (const kind of ['located', 'time-only', 'none'] as const) {
    for (let n = 0; n < (spec[kind] ?? 0); n += 1) {
      index += 1;
      const name = `${kind}-${n}.jpg`;
      const hour = String(8 + index).padStart(2, '0');
      const facts: PhotoFacts =
        kind === 'none' ? {} : kind === 'time-only' ? { takenAt: `${TRIP_DAY}T${hour}:00:00`, offset: '+09:00' } : { takenAt: `${TRIP_DAY}T${hour}:00:00`, offset: '+09:00', lat: 35.68 + index * 0.0001, lng: 139.76 };
      if (device) facts.device = device;
      fake.facts.set(name, facts);
      files.push(new File([name], name, { type: 'image/jpeg' }));
    }
  }
  return files;
}

function heic(count: number): File[] {
  return Array.from({ length: count }, (_, n) => new File([`h${n}`], `photo-${n}.heic`, { type: 'image/heic' }));
}

const summaryOf = (over: Partial<LocationSummary>): LocationSummary => {
  const none = over.none ?? 0;
  const timeOnly = over.timeOnly ?? 0;
  const located = over.located ?? 0;
  return { total: none + timeOnly + located, none, timeOnly, located, missing: none + timeOnly, ...over };
};

const noticeRegion = () => screen.queryByRole('region', { name: /위치 정보가 없어요/ });

// ───────────────────────── 부품 ─────────────────────────

describe('LocationNotice — 보이는 기준과 문구 (AC-PL-3·4)', () => {
  it('위치 있는 사진이 0장이면 "모두" 문구로 보여요', () => {
    render(<LocationNotice summary={summaryOf({ none: 2, timeOnly: 3 })} />);
    const region = noticeRegion() as HTMLElement;
    expect(region).toBeTruthy();
    expect(within(region).getByText('고른 사진 5장 모두 위치 정보가 없어요.')).toBeTruthy();
    // 대화상자가 아니라 본문 안 구역이에요
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('10장 중 6장 없음 → 보이고, 원인별로 장수가 많은 것 먼저', () => {
    render(<LocationNotice summary={summaryOf({ none: 2, timeOnly: 4, located: 4 })} />);
    const region = noticeRegion() as HTMLElement;
    expect(within(region).getByText('사진 10장 중 6장에 위치 정보가 없어요.')).toBeTruthy();
    const lines = within(region)
      .getAllByRole('listitem')
      .map((item) => item.textContent ?? '')
      .filter((text) => text.includes('사진') && text.includes('장:'));
    expect(lines).toEqual([
      '시각만 있고 위치가 없는 사진 4장: 휴대폰의 사진 고르는 창이 위치를 빼고 넘겼을 수 있어요. 카메라의 위치 기록이 꺼져 있었을 수도 있어요.',
      '촬영 정보가 아예 없는 사진 2장: 메신저로 받았거나 화면 캡처·내려받은 사진일 수 있어요.',
    ]);
  });

  it('촬영 정보 없는 사진이 더 많으면 그 줄이 먼저예요', () => {
    render(<LocationNotice summary={summaryOf({ none: 5, timeOnly: 1, located: 2 })} />);
    const text = (noticeRegion() as HTMLElement).textContent ?? '';
    expect(text.indexOf('촬영 정보가 아예 없는 사진 5장')).toBeLessThan(text.indexOf('시각만 있고 위치가 없는 사진 1장'));
  });

  it('0장인 원인 줄은 숨겨요', () => {
    render(<LocationNotice summary={summaryOf({ timeOnly: 6, located: 4 })} />);
    const region = noticeRegion() as HTMLElement;
    expect(region.textContent).toContain('시각만 있고 위치가 없는 사진 6장');
    expect(region.textContent).not.toContain('촬영 정보가 아예 없는 사진');
  });

  it('10장 중 1장만 없으면 보이지 않아요', () => {
    render(<LocationNotice summary={summaryOf({ none: 1, located: 9 })} />);
    expect(noticeRegion()).toBeNull();
  });

  it('모수 0(모두 HEIC 등)이면 보이지 않아요', () => {
    render(<LocationNotice summary={summaryOf({})} />);
    expect(noticeRegion()).toBeNull();
  });

  it('새 여행 + 위치 있는 사진 0장이면 "여행지는 직접 골라 주세요."를 덧붙여요', () => {
    render(<LocationNotice summary={summaryOf({ timeOnly: 3 })} newTrip />);
    expect((noticeRegion() as HTMLElement).textContent).toContain(`${NOTICE_CONTINUE} ${NOTICE_NEW_TRIP}`);
  });

  it('새 여행이어도 위치 있는 사진이 있거나, 있는 여행이면 덧붙이지 않아요', () => {
    render(<LocationNotice summary={summaryOf({ timeOnly: 3, located: 1 })} newTrip />);
    expect((noticeRegion() as HTMLElement).textContent).not.toContain(NOTICE_NEW_TRIP);
    cleanup();
    render(<LocationNotice summary={summaryOf({ timeOnly: 3 })} />);
    const region = noticeRegion() as HTMLElement;
    expect(region.textContent).toContain(NOTICE_CONTINUE);
    expect(region.textContent).not.toContain(NOTICE_NEW_TRIP);
  });

  it('방법 안내(사진의 기기 순서)와 맺음 줄이 있고, 닫기를 누르면 숨겨요', () => {
    render(<LocationNotice summary={summaryOf({ timeOnly: 3, device: 'Apple iPhone 15' })} />);
    const region = noticeRegion() as HTMLElement;
    expect(within(region).getByText(HOW_TO_SUMMARY)).toBeTruthy();
    const labels = within(region)
      .getAllByRole('term')
      .map((term) => term.textContent);
    expect(labels).toEqual([HOW_TO_STEPS.iphone.label, HOW_TO_STEPS.android.label]);
    expect(within(region).getByText(NOTICE_CAMERA_CHECK)).toBeTruthy();
    fireEvent.click(within(region).getByRole('button', { name: '위치 안내 닫기' }));
    expect(noticeRegion()).toBeNull();
  });

  it('닫은 뒤 포커스는 body로 빠지지 않고 닫은 자리(화면 낭독기용 한 줄)로 가요', () => {
    render(<LocationNotice summary={summaryOf({ timeOnly: 3 })} />);
    const close = screen.getByRole('button', { name: '위치 안내 닫기' });
    close.focus();
    fireEvent.click(close);
    expect(noticeRegion()).toBeNull();
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement?.textContent).toBe(NOTICE_DISMISSED);
    expect(document.activeElement?.getAttribute('tabindex')).toBe('-1');
  });

  it('hidden이면 잠깐 감추고, 닫은 상태는 그대로 남아요', () => {
    const summary = summaryOf({ timeOnly: 3 });
    const { rerender } = render(<LocationNotice summary={summary} hidden />);
    expect(noticeRegion()).toBeNull();
    rerender(<LocationNotice summary={summary} />);
    fireEvent.click(screen.getByRole('button', { name: '위치 안내 닫기' }));
    rerender(<LocationNotice summary={summary} hidden />);
    rerender(<LocationNotice summary={summary} />);
    expect(noticeRegion()).toBeNull();
  });
});

// ───────────────────────── 화면 ─────────────────────────

let store: AppStore;
beforeEach(async () => {
  fake.facts.clear();
  fake.picked = [];
  fake.analyse = 0;
  fake.render = 0;
  store = new AppStore(new MemoryRepository());
  await store.init();
  store.updatePreferences((current) => ({ ...current, permissions: { ...current.permissions, photos: 'granted' } }));
});

const wrap = (children: ReactNode) => <StoreProvider store={store}>{children}</StoreProvider>;
const snapshot = () => {
  const state = store.getState();
  return JSON.stringify({ trips: state.trips, photos: state.photos, preferences: state.preferences });
};

const tokyoTrip = (): Trip => makeTrip({ id: 'tk', startDate: '2026-11-20', endDate: '2026-11-23', timezone: 'Asia/Tokyo' });

async function openFlow(files: File[], trip: Trip | null, onSaved = vi.fn()) {
  fake.picked = files;
  if (trip) store.putTrip(trip);
  render(wrap(<PhotoFlowScreen trip={trip} trips={trip ? [trip] : []} allPhotos={[]} today="2026-11-28" onClose={vi.fn()} onSaved={onSaved} />));
  fireEvent.click(screen.getByRole('button', { name: '사진 고르기' }));
  await screen.findByRole('heading', { name: '이렇게 다니셨어요' }, { timeout: 3000 });
  // 비슷한 사진 비교가 끝나야 저장할 수 있어요
  await waitFor(() => expect(screen.queryByText(/비슷한 사진끼리 살펴보는 중이에요/)).toBeNull());
  return { onSaved };
}

/** 미리보기 아래쪽 버튼들 (이름·눌림 가능 여부) */
function footerButtons() {
  const foot = document.querySelector('footer') as HTMLElement;
  return within(foot)
    .getAllByRole('button')
    .map((button) => `${button.textContent}${(button as HTMLButtonElement).disabled ? ' (막힘)' : ''}`);
}

describe('사진 흐름 미리보기 — 안내 (AC-PL-3·4·5)', () => {
  it('위치 있는 사진 0장: "모두" 안내가 요약 칩 아래에 보이고, 기존 `위치 없음 n` 칩도 그대로예요', async () => {
    await openFlow(photos({ 'time-only': 3, none: 1 }), tokyoTrip());
    const summary = screen.getByLabelText('분석 결과');
    expect(within(summary).getByText('위치 없음 4')).toBeTruthy();
    const region = noticeRegion() as HTMLElement;
    expect(within(region).getByText('고른 사진 4장 모두 위치 정보가 없어요.')).toBeTruthy();
    // 요약 칩 바로 다음에 와요
    expect(summary.nextElementSibling).toBe(region);
    // 있는 여행이면 여행지 문구는 없어요
    expect(region.textContent).not.toContain(NOTICE_NEW_TRIP);
  });

  it('10장 중 1장만 위치 없음: 안내는 없고 `위치 없음 1` 칩만 보여요', async () => {
    await openFlow(photos({ located: 9, 'time-only': 1 }), tokyoTrip());
    expect(within(screen.getByLabelText('분석 결과')).getByText('위치 없음 1')).toBeTruthy();
    expect(noticeRegion()).toBeNull();
  });

  it('모두 HEIC(모수 0)면 안내는 없어요', async () => {
    await openFlow(heic(2), tokyoTrip());
    expect(noticeRegion()).toBeNull();
    expect(within(screen.getByLabelText('분석 결과')).getByText('열지 못함 2')).toBeTruthy();
  });

  it('새 여행 만들기 + 위치 있는 사진 0장이면 "여행지는 직접 골라 주세요."가 붙어요', async () => {
    await openFlow(photos({ 'time-only': 2 }), null);
    expect((noticeRegion() as HTMLElement).textContent).toContain(NOTICE_NEW_TRIP);
  });

  it('흐름을 막지 않아요: 닫기 전후 버튼 상태가 같고, 닫기는 아무것도 저장하지 않으며, 저장 장수도 안내 없는 흐름과 같아요', async () => {
    const { onSaved } = await openFlow(photos({ 'time-only': 3 }), tokyoTrip());
    expect(noticeRegion()).toBeTruthy();
    const before = footerButtons();
    expect(before).toContain('사진 3장 저장');
    const stored = snapshot();
    fireEvent.click(screen.getByRole('button', { name: '위치 안내 닫기' }));
    expect(noticeRegion()).toBeNull();
    expect(footerButtons()).toEqual(before);
    expect(snapshot()).toBe(stored);
    // 저장하면 고른 사진 3장이 모두 들어가요 (안내가 장수를 바꾸지 않아요)
    fireEvent.click(screen.getByRole('button', { name: '사진 3장 저장' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled(), { timeout: 3000 });
    expect(onSaved.mock.calls[0]?.[0].photoIds).toHaveLength(3);
    expect(fake.render).toBe(3);
  });

  it('비슷한 사진을 살펴보는 동안에는 저장할 수 없고, 끝나면 시각 없는 사진까지 모두 담아요', async () => {
    let finish = () => {};
    fake.comparing = new Promise((resolve) => { finish = resolve; });
    const opened = openFlow(photos({ 'time-only': 1, none: 3 }), tokyoTrip());
    await screen.findAllByText(/비슷한 사진끼리 살펴보는 중/);
    expect(footerButtons().filter((label) => /저장|확인/.test(label)).every((label) => label.endsWith('(막힘)'))).toBe(true);
    finish();
    fake.comparing = undefined;
    await opened;
    expect(footerButtons()).toContain('사진 4장 저장');
  });

  it('안내가 보일 때와 안 보일 때 같은 장수면 저장 버튼이 같아요', async () => {
    await openFlow(photos({ 'time-only': 3 }), tokyoTrip());
    expect(noticeRegion()).toBeTruthy();
    const withNotice = footerButtons();
    cleanup();
    fake.facts.clear();
    store = new AppStore(new MemoryRepository());
    await store.init();
    store.updatePreferences((current) => ({ ...current, permissions: { ...current.permissions, photos: 'granted' } }));
    await openFlow(photos({ located: 3 }), tokyoTrip());
    expect(noticeRegion()).toBeNull();
    expect(withNotice.filter((label) => label.includes('저장'))).toEqual(footerButtons().filter((label) => label.includes('저장')));
  });
});

describe('사진 가져오기 검토 — 같은 안내, 같은 기준 (AC-PL-6)', () => {
  async function openImport(files: File[]) {
    const trip = tokyoTrip();
    store.putTrip(trip);
    const onApplied = vi.fn();
    render(wrap(<ImportDialog trip={trip} files={files} trips={[trip]} allPhotos={[]} currentDate={TRIP_DAY} onClose={vi.fn()} onApplied={onApplied} />));
    await screen.findByLabelText('결과 요약', {}, { timeout: 3000 });
    return { onApplied };
  }

  it('위치 있는 사진 0장이면 결과 요약 아래에 "모두" 안내를 보여요 (새 여행 문구 없음)', async () => {
    await openImport(photos({ 'time-only': 2, none: 1 }));
    const chips = screen.getByLabelText('결과 요약');
    const region = noticeRegion() as HTMLElement;
    expect(within(region).getByText('고른 사진 3장 모두 위치 정보가 없어요.')).toBeTruthy();
    expect(chips.nextElementSibling).toBe(region);
    expect(region.textContent).not.toContain(NOTICE_NEW_TRIP);
    // 가져오기에는 '흐름'이 없어서 가져오기 문구를 써요
    expect(region.textContent).toContain(NOTICE_CONTINUE_IMPORT);
    expect(region.textContent).not.toContain(NOTICE_CONTINUE);
    expect(fake.analyse).toBe(3);
  });

  it('10장 중 6장 없음 → 갈래별 안내, 10장 중 1장 → 안내 없음', async () => {
    await openImport(photos({ located: 4, 'time-only': 4, none: 2 }));
    const region = noticeRegion() as HTMLElement;
    expect(within(region).getByText('사진 10장 중 6장에 위치 정보가 없어요.')).toBeTruthy();
    expect(region.textContent).toContain('시각만 있고 위치가 없는 사진 4장');
    expect(region.textContent).toContain('촬영 정보가 아예 없는 사진 2장');
    cleanup();
    fake.facts.clear();
    await openImport(photos({ located: 9, none: 1 }));
    expect(noticeRegion()).toBeNull();
  });

  it('모두 HEIC면 안내 없이 기존 실패 안내만 보여요', async () => {
    await openImport(heic(2));
    expect(noticeRegion()).toBeNull();
    expect(within(screen.getByLabelText('결과 요약')).getByText('가져오지 못함 2')).toBeTruthy();
  });

  it('닫기는 이 화면에서만 숨기고, 적용 버튼과 저장소는 그대로예요', async () => {
    await openImport(photos({ 'time-only': 3 }));
    const apply = () => screen.getAllByRole('button').find((button) => /장 적용$|적용할 사진이 없어요/.test(button.textContent ?? '')) as HTMLButtonElement;
    const before = { text: apply().textContent, disabled: apply().disabled };
    const stored = snapshot();
    const close = screen.getByRole('button', { name: '위치 안내 닫기' });
    close.focus();
    fireEvent.click(close);
    expect(noticeRegion()).toBeNull();
    // 대화상자 안에서 포커스가 body로 빠지지 않아요
    expect(document.activeElement).not.toBe(document.body);
    expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true);
    expect({ text: apply().textContent, disabled: apply().disabled }).toEqual(before);
    expect(snapshot()).toBe(stored);
  });
});
