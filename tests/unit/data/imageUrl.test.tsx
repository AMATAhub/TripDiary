/**
 * useImageUrl: 사진 정보가 먼저 보이고 파일은 조금 뒤에 저장돼요(가져오기·흐름 저장).
 * 일찍 읽어 못 찾았어도 저장이 끝나면 다시 읽어 사진이 나오고, 다시 읽기는 횟수가 정해져 있고, object URL은 잡은 만큼만 놓아요.
 */
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IMAGE_RETRY_MAX, StoreProvider, useImageUrl } from '@/data/hooks';
import { MemoryRepository } from '@/data/memoryRepository';
import type { PhotoBlobs } from '@/data/repository';
import { AppStore } from '@/data/store';
import type { PhotoMeta } from '@/domain/types';
import { makePhoto, makeTrip } from '../helpers/factories';

/** 사진 쓰기를 붙잡아 두는 저장소: release()를 부르기 전에는 파일이 저장되지 않아요 */
class GatedRepository extends MemoryRepository {
  private gate: Promise<void> = Promise.resolve();
  private open: () => void = () => undefined;
  reads = 0;
  /** 붙잡아 둔 읽기 (holdReads 동안) */
  heldReads: (() => void)[] = [];
  holdingReads = false;
  hold(): void {
    this.gate = new Promise((resolve) => {
      this.open = resolve;
    });
  }
  release(): void {
    this.open();
  }
  override async putPhoto(meta: PhotoMeta, blobs?: PhotoBlobs): Promise<void> {
    await this.gate;
    return super.putPhoto(meta, blobs);
  }
  override async getPhotoBlob(id: string, variant: 'full' | 'thumb'): Promise<Blob | undefined> {
    this.reads += 1;
    if (this.holdingReads) await new Promise<void>((resolve) => this.heldReads.push(resolve));
    return super.getPhotoBlob(id, variant);
  }
}

const blobs = (): PhotoBlobs => ({ full: new Blob(['full']), thumb: new Blob(['thumb']) });

let repo: GatedRepository;
let store: AppStore;
let created = 0;
const createObjectURL = vi.fn(() => `blob:test-${(created += 1)}`);
const revokeObjectURL = vi.fn();

function wrapper({ children }: { children: ReactNode }) {
  return <StoreProvider store={store}>{children}</StoreProvider>;
}

beforeEach(async () => {
  Object.assign(URL, { createObjectURL, revokeObjectURL });
  createObjectURL.mockClear();
  revokeObjectURL.mockClear();
  repo = new GatedRepository();
  store = new AppStore(repo);
  await store.init();
  store.putTrip(makeTrip());
  await store.flush();
});

afterEach(async () => {
  vi.useRealTimers();
  repo.release();
  await store.flush();
});

describe('useImageUrl', () => {
  it('파일이 저장되기 전에 읽어 실패해도, 저장이 끝나면 다시 읽어 사진이 나와요', async () => {
    repo.hold();
    const saving = store.addPhoto(makePhoto('ph-early', 't1'), blobs());
    // 사진 정보는 바로 보여요 (파일은 아직)
    expect(store.getState().photos.map((photo) => photo.id)).toContain('ph-early');
    const { result } = renderHook(() => useImageUrl('photo:ph-early', 'thumb'), { wrapper });
    await waitFor(() => expect(result.current.failed).toBe(true));
    expect(result.current.url).toBeNull();

    await act(async () => {
      repo.release();
      await saving;
    });
    await waitFor(() => expect(result.current.url).toMatch(/^blob:test-/));
    expect(result.current.failed).toBe(false);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    // 쓰는 동안(save = saving)에는 다시 읽지 않아요: 첫 읽기 + 저장이 끝난 뒤 한 번
    expect(repo.reads).toBe(2);
  });

  it('파일이 끝내 없으면 정해진 횟수까지만 다시 읽고, 그 뒤 저장소가 바뀌어도 읽지 않아요', async () => {
    store.putTrip(makeTrip());
    await store.flush();
    const { result } = renderHook(() => useImageUrl('photo:ph-missing', 'thumb'), { wrapper });
    await waitFor(() => expect(result.current.failed).toBe(true));
    for (let round = 0; round < IMAGE_RETRY_MAX + 3; round += 1) {
      await act(async () => {
        store.updateTrip('t1', (trip) => ({ ...trip, name: `이름 ${round}` }));
        await store.flush();
      });
    }
    expect(repo.reads).toBe(IMAGE_RETRY_MAX);
    expect(result.current.failed).toBe(true);
    expect(createObjectURL).not.toHaveBeenCalled();
  });

  it('잡은 주소만 놓아요: 읽기 전에 사라진 화면은 다른 화면이 쓰는 주소를 지우지 않아요', async () => {
    await store.addPhoto(makePhoto('ph-shared', 't1'), blobs());
    repo.holdingReads = true;
    const first = renderHook(() => useImageUrl('photo:ph-shared', 'thumb'), { wrapper });
    const second = renderHook(() => useImageUrl('photo:ph-shared', 'thumb'), { wrapper });
    expect(repo.heldReads).toHaveLength(2);
    // 첫 화면의 읽기만 끝나 주소를 잡고, 두 번째 화면은 자기 읽기가 끝나기 전에 사라져요
    await act(async () => repo.heldReads[0]?.());
    await waitFor(() => expect(first.result.current.url).toMatch(/^blob:test-/));
    vi.useFakeTimers();
    second.unmount();
    await act(async () => repo.heldReads[1]?.());
    vi.advanceTimersByTime(60_000);
    expect(revokeObjectURL).not.toHaveBeenCalled();
    // 쓰던 화면이 사라지면 잠시 뒤 돌려줘요
    first.unmount();
    vi.advanceTimersByTime(30_000);
    expect(revokeObjectURL).toHaveBeenCalledTimes(1);
  });
});
