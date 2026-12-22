/**
 * 사진 비슷함 비교용 모습 읽기 (기기 안에서만, 저장·전송하지 않아요).
 * - 색·밝기 배치: 16×16으로 줄인 픽셀. 늘 읽어요.
 * - 장면 벡터: 앱에 함께 올린 작은 이미지 모델(models/scene-v1.bin, 440KB). 비교할 사진이 있을 때 한 번만 받아요.
 *   모델을 못 받거나(오프라인) 못 돌리면 색·밝기만으로 비교해요.
 */
import type { PhotoLook } from '@/domain/photoLook';
import { featureFromPixels } from '@/domain/photoLook';
import { type SceneNet, parseSceneNet, sceneVector } from '@/domain/sceneNet';
import { tinyPixels } from './imageResize';
import modelUrl from './models/scene-v1.bin?url';

const SCENE_SIZE = 160;
/** 이보다 오래 걸리면 그 사진은 색으로만 비교해요 */
const SCENE_TIMEOUT_MS = 10_000;
/** 모델을 이 안에 못 받으면 색으로만 비교해요 (느린 연결에서 멈춰 있지 않게) */
const MODEL_TIMEOUT_MS = 20_000;
/** 못 받았으면 이만큼 지난 뒤에 다시 받아 봐요 (사진마다 다시 요청하지 않게) */
const MODEL_RETRY_MS = 60_000;

type Runner = (pixels: Uint8ClampedArray) => Promise<Float32Array | null>;
let runner: Promise<Runner | null> | undefined;
/** 모델을 못 받은 때 */
let failedAt: number | undefined;

/** worker를 못 쓰는 곳에서는 이 스레드에서 돌려요 */
function runHere(net: SceneNet): Runner {
  return (pixels) => Promise.resolve(sceneVector(net, pixels));
}

function runInWorker(model: ArrayBuffer, net: SceneNet): Runner {
  let worker: Worker | null;
  try {
    worker = typeof Worker === 'function' ? new Worker(new URL('./photoLook.worker.ts', import.meta.url), { type: 'module' }) : null;
  } catch {
    worker = null;
  }
  if (!worker) return runHere(net);
  const live = worker;
  let failed = false;
  let nextId = 0;
  const waiting = new Map<number, { pixels: Uint8ClampedArray; resolve: (scene: Float32Array | null) => void }>();
  live.onmessage = (event: MessageEvent<{ id: number; scene: Float32Array | null }>) => {
    waiting.get(event.data.id)?.resolve(event.data.scene);
    waiting.delete(event.data.id);
  };
  live.onerror = (event) => {
    event.preventDefault();
    failed = true;
    live.terminate();
    for (const { pixels, resolve } of waiting.values()) resolve(sceneVector(net, pixels));
    waiting.clear();
  };
  live.postMessage({ model });
  return (pixels) => {
    if (failed) return Promise.resolve(sceneVector(net, pixels));
    return new Promise((resolve) => {
      const id = (nextId += 1);
      waiting.set(id, { pixels, resolve });
      live.postMessage({ id, pixels });
    });
  };
}

async function loadRunner(): Promise<Runner | null> {
  try {
    const response = await fetch(modelUrl, { signal: AbortSignal.timeout(MODEL_TIMEOUT_MS) });
    if (!response.ok) return null;
    const model = await response.arrayBuffer();
    const net = parseSceneNet(model);
    return net ? runInWorker(model, net) : null;
  } catch {
    return null;
  }
}

function sceneRunner(): Promise<Runner | null> {
  if (failedAt !== undefined && performance.now() - failedAt > MODEL_RETRY_MS) {
    runner = undefined;
    failedAt = undefined;
  }
  runner ??= loadRunner().then((loaded) => {
    if (!loaded) failedAt = performance.now();
    return loaded;
  });
  return runner;
}

/** 사진 한 장의 비교용 모습. 사진을 그릴 수 없으면 undefined (순서로만 묶어요) */
export async function photoLook(blob: Blob): Promise<PhotoLook | undefined> {
  const small = await tinyPixels(blob);
  const color = small ? featureFromPixels(small) : null;
  if (!color) return undefined;
  const run = await sceneRunner();
  const pixels = run ? await tinyPixels(blob, SCENE_SIZE) : null;
  if (!run || !pixels) return { color };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const scene = await Promise.race([run(pixels), new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), SCENE_TIMEOUT_MS); })]);
  clearTimeout(timer);
  return scene ? { color, scene } : { color };
}
