/** 사진 장면 벡터 계산 worker: 모델 실행(사진 한 장에 0.1초쯤)이 화면을 멈추지 않게 해요. 계산은 src/domain/sceneNet.ts 그대로예요. */
import { type SceneNet, parseSceneNet, sceneVector } from '@/domain/sceneNet';

let net: SceneNet | null = null;

self.onmessage = (event: MessageEvent<{ model?: ArrayBuffer; id?: number; pixels?: Uint8ClampedArray }>) => {
  const { model, id, pixels } = event.data;
  if (model) net = parseSceneNet(model);
  if (id === undefined || !pixels) return;
  const scene = net ? sceneVector(net, pixels) : null;
  self.postMessage({ id, scene });
};
