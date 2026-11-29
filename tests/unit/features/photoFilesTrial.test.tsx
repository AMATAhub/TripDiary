/**
 * 시험: 파일 앱에서 고르기 (FILES_PICK_TRIAL).
 * - pickFromFiles: 숨긴 파일 입력의 accept가 "*\/*"이고, 고르기·취소를 기존 고르기와 같게 다뤄요.
 * - 사진 흐름 고르기 단계: 시험 버튼과 안내 한 줄, 동의를 먼저 묻고(기존과 같은 안내), 고른 파일은 같은 분석으로 가요. 기존 '사진 고르기'는 그대로예요.
 * 사진 어댑터의 pick·analyse는 가짜예요. pickFromFiles는 진짜를 써서 만든 입력을 직접 확인해요.
 */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { StoreProvider } from '@/data/hooks';
import { MemoryRepository } from '@/data/memoryRepository';
import { AppStore } from '@/data/store';
import { FILES_PICK_ACCEPT, FILES_PICK_TRIAL, pickFromFiles } from '@/features/photocheck/pickFromFiles';
import PhotoFlowScreen from '@/features/photoflow/PhotoFlowScreen';
import { ACCEPT, type AnalyseResult } from '@/platform/photos';
import { makeTrip } from '../helpers/factories';

const fake = vi.hoisted(() => ({
  pick: vi.fn<() => Promise<File[]>>(),
  analyse: vi.fn<(file: File) => Promise<AnalyseResult>>(),
}));

vi.mock('@/platform/photos', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/platform/photos')>();
  return {
    ...actual,
    yieldToUi: async () => undefined,
    photoPlatform: { ...actual.photoPlatform, pick: () => fake.pick(), analyse: (file: File) => fake.analyse(file) },
  };
});

// 운영 값은 꺼져 있어요(FILES_PICK_TRIAL = false). 다시 켤 때를 위해 시험 경로는 스위치를 켠 채로 확인해요.
vi.mock('@/features/photocheck/pickFromFiles', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/photocheck/pickFromFiles')>();
  return { ...actual, FILES_PICK_TRIAL: true };
});

const TRIAL_BUTTON = '파일 앱에서 고르기 (위치 유지 시험)';
const TRIAL_LINE = '안드로이드에서 사진 위치가 빠질 때 시험해 보세요. 파일 앱의 카메라 폴더(DCIM › Camera)에서 골라 주세요.';

const photoFile = (name: string) => new File([name], name, { type: 'image/jpeg' });

function analysed(file: File): AnalyseResult {
  return {
    ok: true,
    photo: { file, fileName: file.name, size: file.size, format: 'jpeg', hash: `hash-${file.name}`, facts: { takenAt: '2026-11-21T10:00:00', offset: '+09:00', lat: 35.68, lng: 139.76 }, preview: new Blob(['p']), width: 40, height: 30 },
  };
}

/** 지금 몸에 붙은 숨긴 파일 입력 */
const fileInputs = () => Array.from(document.body.querySelectorAll<HTMLInputElement>('input[type="file"]'));

/** 파일 선택 창에서 고른 것처럼 (jsdom은 input.files를 못 바꿔서 덮어써요) */
function choose(input: HTMLInputElement, files: File[]) {
  Object.defineProperty(input, 'files', { configurable: true, value: files });
  fireEvent.change(input);
}

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.scrollTo = vi.fn() as unknown as Element['scrollTo'];
  URL.createObjectURL = vi.fn(() => 'blob:fake');
  URL.revokeObjectURL = vi.fn();
  // jsdom에는 <dialog>의 showModal·close가 없어요
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});
afterEach(() => {
  cleanup();
  fileInputs().forEach((input) => input.remove());
});

describe('pickFromFiles', () => {
  it('운영 값의 시험 스위치는 꺼져 있고(실기기 결과), accept는 "*/*"(기존 고르기의 사진 형식 목록과 달라요)', async () => {
    const shipped = await vi.importActual<typeof import('@/features/photocheck/pickFromFiles')>('@/features/photocheck/pickFromFiles');
    expect(shipped.FILES_PICK_TRIAL).toBe(false);
    expect(FILES_PICK_TRIAL).toBe(true);
    expect(FILES_PICK_ACCEPT).toBe('*/*');
    expect(ACCEPT).not.toBe(FILES_PICK_ACCEPT);
  });

  it('숨긴 여러 장 입력을 만들어 누르고, 고르면 그 파일을 돌려주며 입력을 치워요', async () => {
    const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined);
    const promise = pickFromFiles();
    const [input] = fileInputs();
    expect(input).toBeTruthy();
    expect(input?.accept).toBe('*/*');
    expect(input?.multiple).toBe(true);
    expect(input?.hidden).toBe(true);
    expect(click).toHaveBeenCalledTimes(1);
    const file = photoFile('IMG_0001.jpg');
    choose(input as HTMLInputElement, [file]);
    await expect(promise).resolves.toEqual([file]);
    expect(fileInputs()).toHaveLength(0);
    click.mockRestore();
  });

  it("취소('cancel')하면 빈 배열이에요", async () => {
    const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined);
    const promise = pickFromFiles();
    fireEvent(fileInputs()[0] as HTMLInputElement, new Event('cancel'));
    await expect(promise).resolves.toEqual([]);
    expect(fileInputs()).toHaveLength(0);
    click.mockRestore();
  });
});

describe('사진 흐름 고르기 단계 — 파일 앱에서 고르기 (시험)', () => {
  let store: AppStore;
  let click: ReturnType<typeof vi.spyOn>;
  beforeEach(async () => {
    fake.pick.mockReset();
    fake.analyse.mockReset();
    fake.analyse.mockImplementation(async (file) => analysed(file));
    click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined);
    store = new AppStore(new MemoryRepository());
    await store.init();
  });
  afterEach(() => click.mockRestore());

  const wrap = (children: ReactNode) => <StoreProvider store={store}>{children}</StoreProvider>;
  const trip = makeTrip({ id: 'tk', startDate: '2026-11-20', endDate: '2026-11-23', timezone: 'Asia/Tokyo' });
  const open = () => {
    store.putTrip(trip);
    render(wrap(<PhotoFlowScreen trip={trip} trips={[trip]} allPhotos={[]} today="2026-11-28" onClose={vi.fn()} onSaved={vi.fn()} />));
  };
  const grant = () => store.updatePreferences((current) => ({ ...current, permissions: { ...current.permissions, photos: 'granted' } }));
  const consent = () => screen.queryByRole('dialog', { name: '여행 사진을 골라 볼까요?' });

  it('시험 버튼과 안내 한 줄이 있고, 기존 "사진 고르기" 버튼은 그대로예요', () => {
    open();
    expect(screen.getByRole('button', { name: TRIAL_BUTTON })).toBeTruthy();
    expect(screen.getByText(TRIAL_LINE)).toBeTruthy();
    const original = screen.getByRole('button', { name: '사진 고르기' });
    expect(original.textContent).toBe('사진 고르기');
    expect(screen.getByText(/사진 파일을 여기에 끌어다 놓아도 돼요\./)).toBeTruthy();
    // 기존 고르기 버튼이 시험 버튼보다 앞이에요
    expect(original.compareDocumentPosition(screen.getByRole('button', { name: TRIAL_BUTTON })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('아직 허용 전이면 동의를 먼저 묻고(파일 창 안 열림), 받아들이면 파일 앱("*/*")을 열어 고른 사진을 분석해요', async () => {
    open();
    fireEvent.click(screen.getByRole('button', { name: TRIAL_BUTTON }));
    const dialog = consent() as HTMLElement;
    expect(dialog).toBeTruthy();
    expect(fileInputs()).toHaveLength(0);
    expect(fake.pick).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: '사진 고르기' }));
    expect(store.getState().preferences.permissions.photos).toBe('granted');
    const [input] = fileInputs();
    expect(input?.accept).toBe('*/*');
    // 기존 고르기(사진 선택 창)는 부르지 않아요
    expect(fake.pick).not.toHaveBeenCalled();
    const file = photoFile('IMG_0001.jpg');
    choose(input as HTMLInputElement, [file]);
    await screen.findByRole('heading', { name: '이렇게 다니셨어요' }, { timeout: 3000 });
    expect(fake.analyse).toHaveBeenCalledWith(file);
  });

  it('동의를 거절하면 파일 창을 열지 않고, 다음 "사진 고르기"는 기존 고르기 그대로예요', async () => {
    open();
    fireEvent.click(screen.getByRole('button', { name: TRIAL_BUTTON }));
    fireEvent.click(within(consent() as HTMLElement).getByRole('button', { name: '지금은 안 할래요' }));
    expect(fileInputs()).toHaveLength(0);
    expect(store.getState().preferences.permissions.photos).toBe('denied');
    fake.pick.mockResolvedValueOnce([]);
    fireEvent.click(screen.getByRole('button', { name: '사진 고르기' }));
    fireEvent.click(within(consent() as HTMLElement).getByRole('button', { name: '사진 고르기' }));
    await act(async () => undefined);
    expect(fake.pick).toHaveBeenCalledTimes(1);
    expect(fileInputs()).toHaveLength(0);
  });

  it('이미 허용했으면 바로 파일 앱을 열어요. 취소하면 고르기 단계 그대로예요', async () => {
    grant();
    open();
    fireEvent.click(screen.getByRole('button', { name: TRIAL_BUTTON }));
    expect(consent()).toBeNull();
    const [input] = fileInputs();
    expect(input?.accept).toBe('*/*');
    fireEvent(input as HTMLInputElement, new Event('cancel'));
    await act(async () => undefined);
    expect(fake.analyse).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: TRIAL_BUTTON })).toBeTruthy();
    expect(fake.pick).not.toHaveBeenCalled();
  });

  it('기존 "사진 고르기"는 허용한 기기에서 기존 고르기만 불러요 (파일 앱 입력 없음)', async () => {
    grant();
    open();
    fake.pick.mockResolvedValueOnce([]);
    fireEvent.click(screen.getByRole('button', { name: '사진 고르기' }));
    await act(async () => undefined);
    expect(fake.pick).toHaveBeenCalledTimes(1);
    expect(fileInputs()).toHaveLength(0);
  });
});
