/**
 * 카메라 확인하기 (AC-PL-9 ~ AC-PL-14): 진입점 2곳, 동의 거절, 결과 4갈래, 실패·여러 장·취소, 저장 없음, 위치 안 물음.
 * 사진 어댑터(photoPlatform)는 가짜로 바꿔요. 실제 파일 선택창·EXIF 읽기는 부르지 않아요.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { StoreProvider } from '@/data/hooks';
import { MemoryRepository } from '@/data/memoryRepository';
import { AppStore } from '@/data/store';
import type { PhotoFacts } from '@/domain/photoMatch';
import { CAMERA_CHECK_LEAD, CAMERA_CHECK_TITLE, CameraCheckDialog, PICK_SOURCE_LINE, cameraCheckBranch, formatTakenAt } from '@/features/photocheck/CameraCheckDialog';
import { CAMERA_CHECK_ROW, CameraCheckButton, CameraCheckEntry } from '@/features/photocheck/CameraCheckEntry';
import { HOW_TO_SUMMARY } from '@/features/photocheck/HowToLocation';
import { setFakeNow } from '@/platform/clock';
import type { AnalyseResult } from '@/platform/photos';
import { ToastProvider } from '@/ui';
import { makeTrip } from '../helpers/factories';

const fake = vi.hoisted(() => ({
  pick: vi.fn<() => Promise<File[]>>(),
  pickFiles: vi.fn<() => Promise<File[]>>(),
  analyse: vi.fn<(file: File) => Promise<AnalyseResult>>(),
}));

vi.mock('@/platform/photos', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/platform/photos')>();
  return {
    ...actual,
    photoPlatform: { ...actual.photoPlatform, pick: () => fake.pick(), analyse: (file: File) => fake.analyse(file) },
  };
});

// 시험(FILES_PICK_TRIAL): 파일 앱에서 고르기도 가짜로. 운영 값은 꺼져 있지만, 다시 켤 때를 위해 스위치를 켠 채로 확인해요
vi.mock('@/features/photocheck/pickFromFiles', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/photocheck/pickFromFiles')>();
  return { ...actual, FILES_PICK_TRIAL: true, pickFromFiles: () => fake.pickFiles() };
});

const { PermissionsTab } = await import('@/features/settings/PermissionsTab');
const { default: DiaryPage } = await import('@/features/diary/index');

const photoFile = (name = 'IMG_0001.jpg') => new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], name, { type: 'image/jpeg' });

function analysed(file: File, facts: PhotoFacts): AnalyseResult {
  return { ok: true, photo: { file, fileName: file.name, size: file.size, format: 'jpeg', hash: 'h', facts, preview: new Blob(), width: 10, height: 10 } };
}

const HEIC_MESSAGE = 'HEIC/HEIF 사진은 이 브라우저에서 아직 열 수 없어요. 사진 앱에서 JPEG로 내보낸 뒤 다시 골라 주세요.';

let store: AppStore;
const geolocation = { getCurrentPosition: vi.fn(), watchPosition: vi.fn(), clearWatch: vi.fn() };
const fetchSpy = vi.fn(async () => new Response('{}'));
const createUrl = vi.fn(() => 'blob:fake');
const revokeUrl = vi.fn();
const originalCreateUrl = URL.createObjectURL;
const originalRevokeUrl = URL.revokeObjectURL;

beforeAll(() => {
  // jsdom에는 <dialog>의 showModal·close가 없어요
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
  // jsdom에는 scrollIntoView·scrollTo가 없어요 (다이어리 날짜 줄)
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.scrollTo = vi.fn() as unknown as Element['scrollTo'];
  Object.defineProperty(navigator, 'geolocation', { configurable: true, value: geolocation });
  URL.createObjectURL = createUrl;
  URL.revokeObjectURL = revokeUrl;
});
afterAll(() => {
  URL.createObjectURL = originalCreateUrl;
  URL.revokeObjectURL = originalRevokeUrl;
});

beforeEach(async () => {
  store = new AppStore(new MemoryRepository());
  await store.init();
  fake.pick.mockReset();
  fake.pickFiles.mockReset();
  fake.analyse.mockReset();
  geolocation.getCurrentPosition.mockReset();
  geolocation.watchPosition.mockReset();
  fetchSpy.mockClear();
  createUrl.mockClear();
  vi.stubGlobal('fetch', fetchSpy);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  setFakeNow(null);
});

function wrap(children: ReactNode, path = '/') {
  return (
    <MemoryRouter initialEntries={[path]}>
      <StoreProvider store={store}>
        <ToastProvider>{children}</ToastProvider>
      </StoreProvider>
    </MemoryRouter>
  );
}

/** 저장에 관계된 것만 (trips·photos·shared·preferences) */
const saved = () => {
  const { trips, photos, shared, preferences } = store.getState();
  return structuredClone({ trips, photos, shared, preferences });
};

const dialog = () => screen.getByRole('dialog', { name: CAMERA_CHECK_TITLE });

/** 설정 › 권한 › 사진 줄: 새 디자인(settings.nav tripi)은 줄을 눌러 펼쳐야 버튼이 보여요 */
function photosRow() {
  const row = screen.getByRole('region', { name: '사진' });
  const toggle = within(row).getByRole('button', { name: '사진 자세히' });
  if (toggle.getAttribute('aria-expanded') === 'false') fireEvent.click(toggle);
  return row;
}

async function openFromButton() {
  render(wrap(<CameraCheckButton />));
  fireEvent.click(screen.getByRole('button', { name: '카메라 확인하기' }));
  return dialog();
}

async function pickWith(files: File[], results: AnalyseResult[] = []) {
  fake.pick.mockResolvedValueOnce(files);
  results.forEach((result) => fake.analyse.mockResolvedValueOnce(result));
  fireEvent.click(within(dialog()).getByRole('button', { name: '방금 찍은 사진 고르기' }));
  await act(async () => undefined);
}

describe('AC-PL-9 진입점 2곳', () => {
  it('설정 › 권한 › 사진 카드에 "카메라 확인하기" 보조 버튼이 있고 대화상자를 열어요', async () => {
    render(wrap(<PermissionsTab />, '/settings?tab=permissions'));
    const card = photosRow();
    const button = within(card).getByRole('button', { name: '카메라 확인하기' });
    // 주 행동(사진 고르러 가기)은 그대로예요
    expect(within(card).getByRole('link', { name: '사진 고르러 가기' })).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(button);
    expect(dialog()).toBeTruthy();
    expect(fake.pick).not.toHaveBeenCalled();
    // 다른 권한 카드에는 없어요
    expect(within(screen.getByRole('region', { name: '위치' })).queryByRole('button', { name: '카메라 확인하기' })).toBeNull();
  });

  it('다이어리 떠나기 전 한 줄 행은 before에만 있어요', () => {
    const { rerender } = render(wrap(<CameraCheckEntry phase="before" />));
    expect(screen.getByText(CAMERA_CHECK_ROW)).toBeTruthy();
    expect(screen.getByRole('button', { name: '카메라 확인하기' })).toBeTruthy();
    rerender(wrap(<CameraCheckEntry phase="during" />));
    expect(screen.queryByText(CAMERA_CHECK_ROW)).toBeNull();
    rerender(wrap(<CameraCheckEntry phase="after" />));
    expect(screen.queryByText(CAMERA_CHECK_ROW)).toBeNull();
    expect(screen.queryByRole('button', { name: '카메라 확인하기' })).toBeNull();
  });

  it('다이어리 화면: 떠나기 전 여행에만 행이 보이고, 여행 중·다녀온 후에는 없어요', async () => {
    setFakeNow(new Date('2026-11-28T03:00:00.000Z'));
    store.putTrip(makeTrip({ id: 'before', name: '떠나기 전 여행', startDate: '2026-12-10', endDate: '2026-12-12' }));
    store.putTrip(makeTrip({ id: 'during', name: '여행 중 여행', startDate: '2026-11-26', endDate: '2026-11-30' }));
    store.putTrip(makeTrip({ id: 'after', name: '다녀온 여행', startDate: '2026-11-01', endDate: '2026-11-03' }));
    for (const [id, visible] of [
      ['before', true],
      ['during', false],
      ['after', false],
    ] as const) {
      render(wrap(<DiaryPage />, `/diary?trip=${id}`));
      await screen.findByRole('heading', { name: '여행 다이어리' });
      expect(screen.queryByText(CAMERA_CHECK_ROW) !== null).toBe(visible);
      cleanup();
    }
  });
});

describe('AC-PL-10 동의 거절', () => {
  it("'지금은 안 할래요' → 파일 선택창을 열지 않고 store 그대로", async () => {
    const before = saved();
    await openFromButton();
    fireEvent.click(within(dialog()).getByRole('button', { name: '지금은 안 할래요' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(fake.pick).not.toHaveBeenCalled();
    expect(saved()).toEqual(before);
  });

  it('Esc → 파일 선택창을 열지 않고 store 그대로', async () => {
    const before = saved();
    const element = await openFromButton();
    fireEvent(element, new Event('cancel', { cancelable: true }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(fake.pick).not.toHaveBeenCalled();
    expect(saved()).toEqual(before);
    // 다시 열면 설명 단계부터
    fireEvent.click(screen.getByRole('button', { name: '카메라 확인하기' }));
    expect(within(dialog()).getByRole('button', { name: '방금 찍은 사진 고르기' })).toBeTruthy();
  });

  it('설명 문구: 찍기·고르기 두 단계와 저장·서버·위치에 대한 약속', async () => {
    const element = await openFromButton();
    expect(element.textContent).toContain('① 평소 쓰는 카메라 앱으로 아무거나 한 장 찍어 주세요.');
    expect(element.textContent).toContain("② '방금 찍은 사진 고르기'로 그 사진을 골라 주세요.");
    expect(element.textContent).toContain('고른 1장만 이 기기 안에서 열어 촬영 시각·위치(GPS)·기기 이름이 들어 있는지만 봐요. 사진은 저장하지 않고 서버로 보내지 않아요. 지금 위치는 묻지 않아요.');
  });
});

describe('AC-PL-11 결과 4갈래', () => {
  it('갈래 고르기: 둘 다 / 시간만 / 없음({device}만 있어도) / 위치만', () => {
    expect(cameraCheckBranch({ takenAt: '2026-11-28T15:12:00', lat: 35, lng: 139 })).toBe('both');
    expect(cameraCheckBranch({ takenAt: '2026-11-28T15:12:00' })).toBe('time-only');
    expect(cameraCheckBranch({})).toBe('none');
    expect(cameraCheckBranch({ device: 'Apple iPhone 15' })).toBe('none');
    expect(cameraCheckBranch({ lat: 35, lng: 139 })).toBe('location-only');
    // GPS 위성 시각만 있는 것은 촬영 시각으로 보지 않아요
    expect(cameraCheckBranch({ gpsUtc: '2026-11-28T06:12:00Z' })).toBe('none');
  });

  it('촬영 시각은 EXIF 벽시계 글자 그대로 (시간대 변환 없음)', () => {
    expect(formatTakenAt('2026-11-28T15:12:00')).toBe('11월 28일 오후 3:12');
    expect(formatTakenAt('2026-01-05T00:07:59')).toBe('1월 5일 오전 12:07');
    expect(formatTakenAt('2026-07-31T12:00:00')).toBe('7월 31일 오후 12:00');
    expect(formatTakenAt('2026-13-01T10:00:00')).toBeNull();
    expect(formatTakenAt('어제')).toBeNull();
    expect(formatTakenAt(undefined)).toBeNull();
  });

  it('둘 다: 머리 문구 + 시각·위치 "기록돼요", 방법 안내 없음', async () => {
    await openFromButton();
    const file = photoFile();
    // offset(+09:00)이 있어도 벽시계 그대로 보여요
    await pickWith([file], [analysed(file, { takenAt: '2026-11-28T15:12:00', offset: '+09:00', lat: 35.7, lng: 139.8, device: 'Apple iPhone 15' })]);
    const element = dialog();
    expect(within(element).getByText(CAMERA_CHECK_LEAD.both)).toBeTruthy();
    const lines = within(within(element).getByRole('list', { name: '이 사진에 남은 정보' })).getAllByRole('listitem');
    expect(lines.map((line) => line.textContent)).toEqual(['촬영 시각: 기록돼요 (11월 28일 오후 3:12)', '위치: 기록돼요']);
    // 아이콘과 글자가 함께 있어요 (색만으로 구분하지 않음)
    lines.forEach((line) => expect(line.querySelector('svg')).not.toBeNull());
    expect(within(element).queryByText(HOW_TO_SUMMARY)).toBeNull();
    expect(element.textContent).toContain('확인한 사진은 저장하지 않았어요.');
    expect(within(element).getByRole('button', { name: '다른 사진으로 다시 해 보기' })).toBeTruthy();
    expect(within(element).getByRole('button', { name: '닫기' })).toBeTruthy();
    expect(fake.analyse).toHaveBeenCalledWith(file);
  });

  it('시간만: 위치 없음 줄 + 방법 안내 + 원본 고르기 안내', async () => {
    await openFromButton();
    const file = photoFile();
    await pickWith([file], [analysed(file, { takenAt: '2026-11-28T09:05:00', device: 'samsung SM-S921N' })]);
    const element = dialog();
    expect(within(element).getByText(CAMERA_CHECK_LEAD['time-only'])).toBeTruthy();
    expect(element.textContent).toContain('촬영 시각: 기록돼요 (11월 28일 오전 9:05)');
    expect(element.textContent).toContain('위치: 이 사진에는 없어요');
    expect(within(element).getByText(HOW_TO_SUMMARY)).toBeTruthy();
    expect(element.textContent).toContain("사진 고르는 창이 위치를 빼고 넘겼을 수 있어요. 아래 '위치가 빠지지 않게 고르려면'을 보고 다시 골라 보세요. 그래도 같으면 카메라의 위치 기록을 켜 주세요.");
  });

  it('없음: 둘 다 "이 사진에는 없어요" + 방법 안내', async () => {
    await openFromButton();
    const file = photoFile();
    await pickWith([file], [analysed(file, { device: 'Apple iPhone 15' })]);
    const element = dialog();
    expect(within(element).getByText(CAMERA_CHECK_LEAD.none)).toBeTruthy();
    expect(element.textContent).toContain('촬영 시각: 이 사진에는 없어요');
    expect(element.textContent).toContain('위치: 이 사진에는 없어요');
    expect(within(element).getByText(HOW_TO_SUMMARY)).toBeTruthy();
    // 기기가 Apple이면 아이폰 방법이 먼저예요
    expect(within(element).getAllByRole('term').map((term) => term.textContent)).toEqual(['아이폰', '안드로이드']);
    expect(element.textContent).not.toContain('사진 고르는 창이 위치를 빼고 넘겼을 수 있어요');
  });

  it('위치만: 시각 없음 줄, 방법 안내 없음', async () => {
    await openFromButton();
    const file = photoFile();
    await pickWith([file], [analysed(file, { lat: 37.5, lng: 127 })]);
    const element = dialog();
    expect(within(element).getByText(CAMERA_CHECK_LEAD['location-only'])).toBeTruthy();
    expect(element.textContent).toContain('촬영 시각: 이 사진에는 없어요');
    expect(element.textContent).toContain('위치: 기록돼요');
    expect(within(element).queryByText(HOW_TO_SUMMARY)).toBeNull();
  });
});

describe('AC-PL-12 실패·여러 장·취소', () => {
  it('HEIC: failure.message + 다른 사진으로 다시 해 보기 → 다시 고르면 새 결과', async () => {
    await openFromButton();
    const heic = photoFile('IMG_0002.HEIC');
    await pickWith([heic], [{ ok: false, failure: { fileName: heic.name, problem: 'heic', message: HEIC_MESSAGE } }]);
    expect(within(dialog()).getByText(HEIC_MESSAGE)).toBeTruthy();
    expect(within(dialog()).queryByRole('list', { name: '이 사진에 남은 정보' })).toBeNull();
    const jpeg = photoFile();
    fake.pick.mockResolvedValueOnce([jpeg]);
    fake.analyse.mockResolvedValueOnce(analysed(jpeg, { takenAt: '2026-11-28T15:12:00', lat: 1, lng: 2 }));
    fireEvent.click(within(dialog()).getByRole('button', { name: '다른 사진으로 다시 해 보기' }));
    await act(async () => undefined);
    expect(within(dialog()).queryByText(HEIC_MESSAGE)).toBeNull();
    expect(within(dialog()).getByText(CAMERA_CHECK_LEAD.both)).toBeTruthy();
    expect(fake.pick).toHaveBeenCalledTimes(2);
  });

  it('여러 장: 첫 장만 읽고 알려 줘요', async () => {
    await openFromButton();
    const files = [photoFile('a.jpg'), photoFile('b.jpg'), photoFile('c.jpg')];
    await pickWith(files, [analysed(files[0] as File, { takenAt: '2026-11-28T15:12:00', lat: 1, lng: 2 })]);
    expect(fake.analyse).toHaveBeenCalledTimes(1);
    expect(fake.analyse).toHaveBeenCalledWith(files[0]);
    expect(within(dialog()).getByText('여러 장을 고르셔서 첫 번째 사진만 확인했어요.')).toBeTruthy();
  });

  it('한 장이면 여러 장 알림이 없어요', async () => {
    await openFromButton();
    const file = photoFile();
    await pickWith([file], [analysed(file, {})]);
    expect(within(dialog()).queryByText('여러 장을 고르셔서 첫 번째 사진만 확인했어요.')).toBeNull();
  });

  it('고르기 취소(빈 배열) → 설명 단계 그대로, 읽지 않아요', async () => {
    await openFromButton();
    await pickWith([]);
    expect(fake.analyse).not.toHaveBeenCalled();
    expect(within(dialog()).getByRole('button', { name: '방금 찍은 사진 고르기' })).toBeTruthy();
    expect(within(dialog()).getByRole('button', { name: '지금은 안 할래요' })).toBeTruthy();
  });
});

describe('AC-PL-13 저장 없음 · AC-PL-14 위치 안 물음', () => {
  it('설정에서 4갈래와 실패를 모두 거쳐도 store·네트워크·위치 그대로, 대화상자는 object URL을 만들지 않아요', async () => {
    render(wrap(<PermissionsTab />, '/settings?tab=permissions'));
    // 권한 탭은 들어올 때 브라우저 상태를 읽어 기록해요. 그게 끝난 뒤를 기준으로 봐요
    await act(async () => undefined);
    await waitFor(() => expect(store.getState().preferences.permissions.photos).toBe('unknown'));
    const before = saved();
    fireEvent.click(within(photosRow()).getByRole('button', { name: '카메라 확인하기' }));
    const runs: PhotoFacts[] = [{ takenAt: '2026-11-28T15:12:00', lat: 35, lng: 139 }, { takenAt: '2026-11-28T15:12:00' }, {}, { lat: 35, lng: 139 }];
    for (const [index, facts] of runs.entries()) {
      const file = photoFile(`p${index}.jpg`);
      fake.pick.mockResolvedValueOnce([file, photoFile('extra.jpg')]);
      fake.analyse.mockResolvedValueOnce(analysed(file, facts));
      const label = index === 0 ? '방금 찍은 사진 고르기' : '다른 사진으로 다시 해 보기';
      fireEvent.click(within(dialog()).getByRole('button', { name: label }));
      await act(async () => undefined);
    }
    const heic = photoFile('x.heic');
    fake.pick.mockResolvedValueOnce([heic]);
    fake.analyse.mockResolvedValueOnce({ ok: false, failure: { fileName: heic.name, problem: 'heic', message: HEIC_MESSAGE } });
    fireEvent.click(within(dialog()).getByRole('button', { name: '다른 사진으로 다시 해 보기' }));
    await act(async () => undefined);
    fireEvent.click(within(dialog()).getByRole('button', { name: '닫기' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    await act(async () => undefined);

    expect(fake.analyse).toHaveBeenCalledTimes(5);
    expect(saved()).toEqual(before);
    // preferences.permissions도 그대로예요 (사진 권한을 'granted'로 바꾸지 않아요)
    expect(store.getState().preferences.permissions).toEqual(before.preferences.permissions);
    expect(store.getState().save).toBe('idle');
    // 사진 바이트를 보내는 요청 0 (어떤 요청도 없어요)
    expect(fetchSpy).not.toHaveBeenCalled();
    // 대화상자 코드는 object URL을 만들지 않아요 (플랫폼 안의 썸네일은 가짜 analyse라 여기서 보지 않아요)
    expect(createUrl).not.toHaveBeenCalled();
    // 지금 위치를 묻지 않아요
    expect(geolocation.getCurrentPosition).not.toHaveBeenCalled();
    expect(geolocation.watchPosition).not.toHaveBeenCalled();
  });

  it('다이어리 떠나기 전 행에서 거쳐도 store 그대로, 위치 안 물음', async () => {
    render(wrap(<CameraCheckEntry phase="before" />));
    const before = saved();
    fireEvent.click(screen.getByRole('button', { name: '카메라 확인하기' }));
    const file = photoFile();
    await pickWith([file], [analysed(file, { takenAt: '2026-11-28T15:12:00' })]);
    fireEvent(dialog(), new Event('cancel', { cancelable: true }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(saved()).toEqual(before);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(geolocation.getCurrentPosition).not.toHaveBeenCalled();
    expect(geolocation.watchPosition).not.toHaveBeenCalled();
  });

  it('읽는 중에는 다시 해 보기가 aria-disabled이고 눌러도 아무 일도 없어요 (포커스는 버튼에 남아요)', async () => {
    await openFromButton();
    const file = photoFile();
    let resolve: (value: AnalyseResult) => void = () => undefined;
    fake.pick.mockResolvedValueOnce([file]);
    fake.analyse.mockReturnValueOnce(new Promise<AnalyseResult>((done) => (resolve = done)));
    const primary = within(dialog()).getByRole('button', { name: '방금 찍은 사진 고르기' });
    primary.focus();
    fireEvent.click(primary);
    await act(async () => undefined);
    expect(within(dialog()).getByText('사진을 읽고 있어요…')).toBeTruthy();
    const retry = within(dialog()).getByRole('button', { name: '다른 사진으로 다시 해 보기' });
    expect(retry.getAttribute('aria-disabled')).toBe('true');
    expect(retry.hasAttribute('disabled')).toBe(false);
    // 같은 버튼이라 포커스가 body로 빠지지 않아요
    expect(document.activeElement).toBe(retry);
    fireEvent.click(retry);
    await act(async () => undefined);
    expect(fake.pick).toHaveBeenCalledTimes(1);
    await act(async () => resolve(analysed(file, {})));
    expect(within(dialog()).getByText(CAMERA_CHECK_LEAD.none)).toBeTruthy();
    expect(within(dialog()).getByRole('button', { name: '다른 사진으로 다시 해 보기' }).getAttribute('aria-disabled')).toBe('false');
  });
});

describe('닫았다 다시 열기 (open=false 되돌리기)', () => {
  function Harness({ open }: { open: boolean }) {
    return <CameraCheckDialog open={open} onClose={() => undefined} />;
  }

  it('읽는 중에 닫았다 다시 열면 늦게 온 결과는 버리고 설명 단계예요', async () => {
    const { rerender } = render(wrap(<Harness open />));
    const file = photoFile();
    let resolve: (value: AnalyseResult) => void = () => undefined;
    fake.pick.mockResolvedValueOnce([file]);
    fake.analyse.mockReturnValueOnce(new Promise<AnalyseResult>((done) => (resolve = done)));
    fireEvent.click(within(dialog()).getByRole('button', { name: '방금 찍은 사진 고르기' }));
    await act(async () => undefined);
    expect(within(dialog()).getByText('사진을 읽고 있어요…')).toBeTruthy();
    rerender(wrap(<Harness open={false} />));
    expect(screen.queryByRole('dialog')).toBeNull();
    rerender(wrap(<Harness open />));
    expect(within(dialog()).getByRole('button', { name: '방금 찍은 사진 고르기' })).toBeTruthy();
    await act(async () => resolve(analysed(file, { takenAt: '2026-11-28T15:12:00', lat: 1, lng: 2 })));
    // 늦게 온 결과는 보이지 않고 설명 단계 그대로예요
    expect(within(dialog()).queryByText(CAMERA_CHECK_LEAD.both)).toBeNull();
    expect(within(dialog()).queryByRole('list', { name: '이 사진에 남은 정보' })).toBeNull();
    expect(within(dialog()).getByRole('button', { name: '방금 찍은 사진 고르기' })).toBeTruthy();
    expect(within(dialog()).getByRole('button', { name: '지금은 안 할래요' })).toBeTruthy();
    // 다시 열린 뒤에는 새로 고를 수 있어요 (읽는 중 표시가 풀려 있어요)
    const next = photoFile('next.jpg');
    await pickWith([next], [analysed(next, { takenAt: '2026-11-28T15:12:00' })]);
    expect(fake.pick).toHaveBeenCalledTimes(2);
    expect(within(dialog()).getByText(CAMERA_CHECK_LEAD['time-only'])).toBeTruthy();
  });

  it('고르는 중에 닫았다 다시 열면 늦게 고른 사진은 읽지 않아요', async () => {
    const { rerender } = render(wrap(<Harness open />));
    let resolvePick: (value: File[]) => void = () => undefined;
    fake.pick.mockReturnValueOnce(new Promise<File[]>((done) => (resolvePick = done)));
    fireEvent.click(within(dialog()).getByRole('button', { name: '방금 찍은 사진 고르기' }));
    await act(async () => undefined);
    rerender(wrap(<Harness open={false} />));
    expect(screen.queryByRole('dialog')).toBeNull();
    rerender(wrap(<Harness open />));
    await act(async () => resolvePick([photoFile()]));
    expect(fake.analyse).not.toHaveBeenCalled();
    expect(within(dialog()).queryByText('사진을 읽고 있어요…')).toBeNull();
    expect(within(dialog()).getByRole('button', { name: '방금 찍은 사진 고르기' })).toBeTruthy();
    // 다시 고르면 새로 시작해요
    const next = photoFile('next.jpg');
    await pickWith([next], [analysed(next, { lat: 1, lng: 2 })]);
    expect(fake.pick).toHaveBeenCalledTimes(2);
    expect(fake.analyse).toHaveBeenCalledTimes(1);
    expect(within(dialog()).getByText(CAMERA_CHECK_LEAD['location-only'])).toBeTruthy();
  });

  it('알림 구역은 늘 있고 머리말·상태 한 줄만 담아요', async () => {
    render(wrap(<Harness open />));
    const live = () => dialog().querySelector('[aria-live="polite"]') as HTMLElement;
    expect(live()).not.toBeNull();
    expect(live().textContent).toBe('');
    const file = photoFile();
    await pickWith([file], [analysed(file, { takenAt: '2026-11-28T09:05:00' })]);
    expect(live().textContent).toBe(CAMERA_CHECK_LEAD['time-only']);
    // 자세한 줄과 방법 안내는 알림 구역 밖이에요
    expect(within(live()).queryByRole('list')).toBeNull();
    expect(within(live()).queryByText(HOW_TO_SUMMARY)).toBeNull();
    expect(within(dialog()).getByText(HOW_TO_SUMMARY)).toBeTruthy();
  });
});

describe('시험: 파일 앱에서 고르기 (FILES_PICK_TRIAL)', () => {
  const TRIAL = '파일 앱에서 고르기 (시험)';

  it('설명 단계에 시험 버튼이 있고, 기존 두 버튼은 그대로예요', async () => {
    const element = await openFromButton();
    expect(within(element).getByRole('button', { name: TRIAL })).toBeTruthy();
    expect(within(element).getByRole('button', { name: '방금 찍은 사진 고르기' })).toBeTruthy();
    expect(within(element).getByRole('button', { name: '지금은 안 할래요' })).toBeTruthy();
    expect(fake.pick).not.toHaveBeenCalled();
    expect(fake.pickFiles).not.toHaveBeenCalled();
  });

  it('파일 앱으로 고르면 같은 분석을 거치고 "고른 곳: 파일 앱"을 보여요. 다시 해 보기도 파일 앱이에요', async () => {
    expect(PICK_SOURCE_LINE).toEqual({ photos: '고른 곳: 사진 선택 창', files: '고른 곳: 파일 앱' });
    await openFromButton();
    const file = photoFile();
    fake.pickFiles.mockResolvedValueOnce([file]);
    fake.analyse.mockResolvedValueOnce(analysed(file, { takenAt: '2026-11-28T15:12:00', lat: 35, lng: 139 }));
    fireEvent.click(within(dialog()).getByRole('button', { name: TRIAL }));
    await act(async () => undefined);
    expect(fake.pick).not.toHaveBeenCalled();
    expect(fake.analyse).toHaveBeenCalledWith(file);
    expect(within(dialog()).getByText(CAMERA_CHECK_LEAD.both)).toBeTruthy();
    expect(within(dialog()).getByText('고른 곳: 파일 앱')).toBeTruthy();
    // 다시 해 보기: 같은 곳(파일 앱)에서 골라요
    const next = photoFile('next.jpg');
    fake.pickFiles.mockResolvedValueOnce([next]);
    fake.analyse.mockResolvedValueOnce(analysed(next, { takenAt: '2026-11-28T15:12:00' }));
    fireEvent.click(within(dialog()).getByRole('button', { name: '다른 사진으로 다시 해 보기' }));
    await act(async () => undefined);
    expect(fake.pickFiles).toHaveBeenCalledTimes(2);
    expect(fake.pick).not.toHaveBeenCalled();
    expect(within(dialog()).getByText(CAMERA_CHECK_LEAD['time-only'])).toBeTruthy();
    expect(within(dialog()).getByText('고른 곳: 파일 앱')).toBeTruthy();
  });

  it('기존 버튼으로 고르면 "고른 곳: 사진 선택 창"이고 다시 해 보기도 사진 선택 창이에요', async () => {
    await openFromButton();
    const file = photoFile();
    await pickWith([file], [analysed(file, { takenAt: '2026-11-28T15:12:00' })]);
    expect(within(dialog()).getByText('고른 곳: 사진 선택 창')).toBeTruthy();
    const next = photoFile('next.jpg');
    fake.pick.mockResolvedValueOnce([next]);
    fake.analyse.mockResolvedValueOnce(analysed(next, {}));
    fireEvent.click(within(dialog()).getByRole('button', { name: '다른 사진으로 다시 해 보기' }));
    await act(async () => undefined);
    expect(fake.pick).toHaveBeenCalledTimes(2);
    expect(fake.pickFiles).not.toHaveBeenCalled();
    expect(within(dialog()).getByText('고른 곳: 사진 선택 창')).toBeTruthy();
  });

  it('사진이 아닌 파일: 분석의 안내 문구 + 고른 곳. 파일 앱 고르기를 취소하면 설명 단계 그대로예요', async () => {
    await openFromButton();
    fake.pickFiles.mockResolvedValueOnce([]);
    fireEvent.click(within(dialog()).getByRole('button', { name: TRIAL }));
    await act(async () => undefined);
    expect(fake.analyse).not.toHaveBeenCalled();
    expect(within(dialog()).getByRole('button', { name: TRIAL })).toBeTruthy();
    const pdf = new File(['%PDF'], 'doc.pdf', { type: 'application/pdf' });
    fake.pickFiles.mockResolvedValueOnce([pdf]);
    fake.analyse.mockResolvedValueOnce({ ok: false, failure: { fileName: pdf.name, problem: 'unknown-format', message: '실제 파일 형식을 알 수 없어요. JPEG·PNG·WebP 사진으로 골라 주세요.' } });
    fireEvent.click(within(dialog()).getByRole('button', { name: TRIAL }));
    await act(async () => undefined);
    expect(within(dialog()).getByText('실제 파일 형식을 알 수 없어요. JPEG·PNG·WebP 사진으로 골라 주세요.')).toBeTruthy();
    expect(within(dialog()).getByText('고른 곳: 파일 앱')).toBeTruthy();
  });

  it('파일 앱으로 확인해도 store·네트워크·위치 그대로예요', async () => {
    render(wrap(<PermissionsTab />, '/settings?tab=permissions'));
    await act(async () => undefined);
    await waitFor(() => expect(store.getState().preferences.permissions.photos).toBe('unknown'));
    const before = saved();
    fireEvent.click(within(photosRow()).getByRole('button', { name: '카메라 확인하기' }));
    const file = photoFile();
    fake.pickFiles.mockResolvedValueOnce([file, photoFile('extra.jpg')]);
    fake.analyse.mockResolvedValueOnce(analysed(file, { takenAt: '2026-11-28T15:12:00', lat: 35, lng: 139 }));
    fireEvent.click(within(dialog()).getByRole('button', { name: TRIAL }));
    await act(async () => undefined);
    expect(within(dialog()).getByText('여러 장을 고르셔서 첫 번째 사진만 확인했어요.')).toBeTruthy();
    fireEvent.click(within(dialog()).getByRole('button', { name: '닫기' }));
    await act(async () => undefined);
    expect(fake.analyse).toHaveBeenCalledTimes(1);
    expect(saved()).toEqual(before);
    expect(store.getState().save).toBe('idle');
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(createUrl).not.toHaveBeenCalled();
    expect(geolocation.getCurrentPosition).not.toHaveBeenCalled();
    expect(geolocation.watchPosition).not.toHaveBeenCalled();
    // 다시 열면 설명 단계, 고른 곳 줄 없음
    fireEvent.click(within(photosRow()).getByRole('button', { name: '카메라 확인하기' }));
    expect(within(dialog()).queryByText(/^고른 곳:/)).toBeNull();
  });
});
