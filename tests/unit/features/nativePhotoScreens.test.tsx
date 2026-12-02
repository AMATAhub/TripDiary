/**
 * iOS 앱 사진 선택기와 화면 (리뷰 S2·Nit·L4·L5, 보안 M1):
 * - 앱 고르기 실패(native-pick-*)는 "거절"이 아니라 실패 안내로 보여요. 다이어리 토스트는 앱에서 "끌어다 놓기"를 말하지 않아요.
 * - 흐름 저장·일기 가져오기·카메라 확인이 끝나면 고른 사진을 놓아줘요(photoPlatform.release → 앱이 사본을 지워요).
 * - 카메라 확인은 파일 자체의 EXIF만 봐요(fileExifOnly).
 * - 설정의 사진 권한 안내와 동의 창은 iOS 앱이면 사진 보관함 권한을 묻는다고 알려요.
 * 사진 어댑터(photoPlatform)의 pick·analyse·release와 앱 여부(nativePhotosAvailable)는 가짜예요.
 */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { StoreProvider } from '@/data/hooks';
import { MemoryRepository } from '@/data/memoryRepository';
import { AppStore } from '@/data/store';
import { ImportDialog } from '@/features/diary/import/ImportDialog';
import { PhotoConsentDialog } from '@/features/diary/import/PhotoConsentDialog';
import { CameraCheckDialog } from '@/features/photocheck/CameraCheckDialog';
import PhotoFlowScreen from '@/features/photoflow/PhotoFlowScreen';
import { requestPermission } from '@/features/settings/permissionsWeb';
import { setFakeNow } from '@/platform/clock';
import { type AnalyseOptions, type AnalyseResult, NATIVE_PICK_FAILED, PHOTO_ACCESS_NATIVE, PHOTO_ACCESS_WEB } from '@/platform/photos';
import { ToastProvider } from '@/ui';
import { makeTrip } from '../helpers/factories';

const fake = vi.hoisted(() => ({
  native: false,
  pick: vi.fn<() => Promise<File[]>>(),
  analyse: vi.fn<(file: File, options?: AnalyseOptions) => Promise<AnalyseResult>>(),
  release: vi.fn<(files: readonly Blob[]) => void>(),
}));

vi.mock('@/platform/native/photos', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/platform/native/photos')>();
  return { ...actual, nativePhotosAvailable: () => fake.native };
});

vi.mock('@/platform/photos', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/platform/photos')>();
  return {
    ...actual,
    yieldToUi: async () => undefined,
    photoPlatform: {
      ...actual.photoPlatform,
      pick: () => fake.pick(),
      analyse: (file: File, options?: AnalyseOptions) => fake.analyse(file, options),
      render: async (blob: Blob) => ({ full: new Blob([blob], { type: 'image/jpeg' }), thumb: new Blob(['t'], { type: 'image/jpeg' }), width: 40, height: 30 }),
      release: (files: readonly Blob[]) => fake.release(files),
    },
  };
});

const { default: DiaryPage } = await import('@/features/diary/index');

const DECLINED_NOTE = '사진 없이도 방문 기록과 감상은 그대로 남길 수 있어요. 마음이 바뀌면 ‘사진 고르기’를 다시 눌러 주세요.';
const WEB_TOAST = '사진 선택 창을 열지 못했어요. 사진 파일을 이 화면에 끌어다 놓아도 돼요.';

const photoFile = (name: string) => new File([name], name, { type: 'image/jpeg' });

function analysed(file: File, facts: AnalyseResult extends infer R ? (R extends { ok: true; photo: { facts: infer F } } ? F : never) : never): AnalyseResult {
  return { ok: true, photo: { file, fileName: file.name, size: file.size, format: 'jpeg', hash: `hash-${file.name}`, facts, preview: new Blob(['p']), width: 40, height: 30 } };
}

let store: AppStore;

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.scrollTo = vi.fn() as unknown as Element['scrollTo'];
  URL.createObjectURL = vi.fn(() => 'blob:fake');
  URL.revokeObjectURL = vi.fn();
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});

beforeEach(async () => {
  fake.native = false;
  fake.pick.mockReset();
  fake.analyse.mockReset();
  fake.release.mockReset();
  fake.analyse.mockImplementation(async (file) => analysed(file, { takenAt: '2026-11-21T10:00:00', offset: '+09:00', lat: 35.68, lng: 139.76 }));
  store = new AppStore(new MemoryRepository());
  await store.init();
});

afterEach(() => {
  cleanup();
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

const grant = () => store.updatePreferences((current) => ({ ...current, permissions: { ...current.permissions, photos: 'granted' } }));

describe('사진 흐름: 앱 고르기 실패는 거절이 아니라 실패 안내', () => {
  const trip = makeTrip({ id: 'tk', startDate: '2026-11-20', endDate: '2026-11-23', timezone: 'Asia/Tokyo' });
  const open = (onSaved = vi.fn()) => {
    store.putTrip(trip);
    render(wrap(<PhotoFlowScreen trip={trip} trips={[trip]} allPhotos={[]} today="2026-11-28" onClose={vi.fn()} onSaved={onSaved} />));
  };

  for (const reason of ['error', 'busy', 'timeout']) {
    it(`native-pick-${reason} → "${NATIVE_PICK_FAILED}" (거절 안내 아님)`, async () => {
      grant();
      open();
      fake.pick.mockRejectedValueOnce(new Error(`native-pick-${reason}`));
      fireEvent.click(screen.getByRole('button', { name: '사진 고르기' }));
      expect(await screen.findByText(NATIVE_PICK_FAILED)).toBeTruthy();
      expect(screen.queryByText(DECLINED_NOTE)).toBeNull();
      // 다시 눌러 고르면 안내가 사라져요
      fake.pick.mockResolvedValueOnce([]);
      fireEvent.click(screen.getByRole('button', { name: '사진 고르기' }));
      await act(async () => undefined);
      expect(screen.queryByText(NATIVE_PICK_FAILED)).toBeNull();
    });
  }

  it('그 밖의 실패는 지금처럼 거절 안내예요(웹 경로 그대로)', async () => {
    grant();
    open();
    fake.pick.mockRejectedValueOnce(new Error('boom'));
    fireEvent.click(screen.getByRole('button', { name: '사진 고르기' }));
    expect(await screen.findByText(DECLINED_NOTE)).toBeTruthy();
    expect(screen.queryByText(NATIVE_PICK_FAILED)).toBeNull();
  });

  it('저장이 끝나면 고른 사진을 놓아줘요(앱 사본 지우기)', async () => {
    grant();
    const onSaved = vi.fn();
    open(onSaved);
    const files = [photoFile('IMG_0001.jpg'), photoFile('IMG_0002.jpg')];
    fake.pick.mockResolvedValueOnce(files);
    fireEvent.click(screen.getByRole('button', { name: '사진 고르기' }));
    await screen.findByRole('heading', { name: '이렇게 다니셨어요' }, { timeout: 3000 });
    expect(fake.release).not.toHaveBeenCalled();
    const save = screen.getAllByRole('button', { name: /장 저장$/ })[0] as HTMLElement;
    fireEvent.click(save);
    await vi.waitFor(() => expect(onSaved).toHaveBeenCalled(), { timeout: 3000 });
    expect(fake.release).toHaveBeenCalledTimes(1);
    expect(fake.release.mock.calls[0]?.[0]).toEqual(files);
  });
});

describe('다이어리: 사진 가져오기 고르기 실패 토스트', () => {
  const openDiary = async () => {
    setFakeNow(new Date('2026-11-28T03:00:00.000Z'));
    store.putTrip(makeTrip({ id: 'during', name: '여행 중 여행', startDate: '2026-11-26', endDate: '2026-11-30' }));
    grant();
    render(wrap(<DiaryPage />, '/diary?trip=during'));
    await screen.findByRole('heading', { name: '여행 다이어리' });
  };

  it('앱 고르기 실패면 "끌어다 놓기" 없이 앱 실패 안내', async () => {
    await openDiary();
    fake.pick.mockRejectedValueOnce(new Error('native-pick-error'));
    fireEvent.click(screen.getAllByRole('button', { name: '사진 가져오기' })[0] as HTMLElement);
    expect(await screen.findByText(NATIVE_PICK_FAILED)).toBeTruthy();
    expect(screen.queryByText(/끌어다 놓아도 돼요/)).toBeNull();
  });

  it('웹 고르기 실패는 지금 문구 그대로', async () => {
    await openDiary();
    fake.pick.mockRejectedValueOnce(new Error('boom'));
    fireEvent.click(screen.getAllByRole('button', { name: '사진 가져오기' })[0] as HTMLElement);
    expect(await screen.findByText(WEB_TOAST)).toBeTruthy();
  });
});

describe('일기 사진 가져오기: 적용이 끝나면 놓아줘요', () => {
  it('적용 뒤 고른 사진을 모두 놓아주고, 그 전에는 놓아주지 않아요', async () => {
    const trip = makeTrip({ id: 'tk', startDate: '2026-11-20', endDate: '2026-11-23', timezone: 'Asia/Tokyo' });
    store.putTrip(trip);
    const files = [photoFile('IMG_0001.jpg')];
    const onApplied = vi.fn();
    render(wrap(<ImportDialog trip={trip} files={files} trips={[trip]} allPhotos={[]} currentDate="2026-11-21" onClose={vi.fn()} onApplied={onApplied} />));
    const apply = await screen.findByRole('button', { name: /장 적용$/ }, { timeout: 3000 });
    expect(fake.release).not.toHaveBeenCalled();
    fireEvent.click(apply);
    await vi.waitFor(() => expect(onApplied).toHaveBeenCalled(), { timeout: 3000 });
    expect(fake.release).toHaveBeenCalledWith(files);
  });
});

describe('카메라 확인: 파일 EXIF만 보고, 끝나면 놓아줘요', () => {
  it('analyse에 fileExifOnly를 주고, 결과가 나온 뒤 고른 사진을 모두 놓아줘요', async () => {
    const files = [photoFile('IMG_0001.jpg'), photoFile('IMG_0002.jpg')];
    fake.pick.mockResolvedValueOnce(files);
    render(wrap(<CameraCheckDialog open onClose={vi.fn()} />));
    fireEvent.click(screen.getByRole('button', { name: '방금 찍은 사진 고르기' }));
    await vi.waitFor(() => expect(fake.release).toHaveBeenCalledTimes(1));
    expect(fake.analyse).toHaveBeenCalledWith(files[0], { fileExifOnly: true });
    expect(fake.release.mock.calls[0]?.[0]).toEqual(files);
  });

  it('읽기에 실패해도 놓아줘요', async () => {
    const files = [photoFile('IMG_0001.jpg')];
    fake.pick.mockResolvedValueOnce(files);
    fake.analyse.mockRejectedValueOnce(new Error('x'));
    render(wrap(<CameraCheckDialog open onClose={vi.fn()} />));
    fireEvent.click(screen.getByRole('button', { name: '방금 찍은 사진 고르기' }));
    await vi.waitFor(() => expect(fake.release).toHaveBeenCalledWith(files));
  });
});

describe('사진 권한 안내 (설정·동의 창)', () => {
  it('브라우저·안드로이드: 따로 허용할 필요가 없어요', async () => {
    await expect(requestPermission('photos')).resolves.toEqual({ state: 'unknown', message: PHOTO_ACCESS_WEB });
  });

  it('iOS 앱(사진 연결): 사진 보관함 권한을 묻고, 거절해도 사진은 넣을 수 있다고 알려요', async () => {
    fake.native = true;
    await expect(requestPermission('photos')).resolves.toEqual({ state: 'unknown', message: PHOTO_ACCESS_NATIVE });
  });

  it('동의 창: iOS 앱이면 시스템 권한 창 전에 이유 한 줄을 보여요', () => {
    const { unmount } = render(<PhotoConsentDialog open onAccept={vi.fn()} onDecline={vi.fn()} />);
    expect(screen.queryByText(/사진 보관함 권한을 한 번 물어요/)).toBeNull();
    unmount();
    fake.native = true;
    render(<PhotoConsentDialog open onAccept={vi.fn()} onDecline={vi.fn()} />);
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/사진 보관함 권한을 한 번 물어요/)).toBeTruthy();
  });
});
