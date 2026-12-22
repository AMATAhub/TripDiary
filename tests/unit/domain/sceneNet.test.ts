/** 사진 장면 모델 실행기 (src/domain/sceneNet.ts): 앱에 넣은 모델 파일이 읽히고, 틀린 파일에는 조용히 null을 돌려줘요. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseSceneNet, sceneVector } from '@/domain/sceneNet';

const file = readFileSync('src/platform/models/scene-v1.bin');
const model = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
const SIZE = 160;

/** 가로·세로 줄무늬 그림 (rgba) */
function stripes(vertical: boolean, width: number, shift = 0): Uint8ClampedArray {
  const out = new Uint8ClampedArray(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y += 1)
    for (let x = 0; x < SIZE; x += 1) {
      const on = Math.floor(((vertical ? x : y) + shift) / width) % 2 === 0;
      out.set(on ? [230, 200, 120, 255] : [40, 60, 90, 255], (y * SIZE + x) * 4);
    }
  return out;
}
const dot = (a: Float32Array, b: Float32Array) => a.reduce((sum, value, index) => sum + value * (b[index] as number), 0);

describe('sceneNet', () => {
  const net = parseSceneNet(model);

  it('앱에 넣은 모델을 읽고 길이 1인 벡터를 내요. 조금 밀린 같은 그림이 다른 그림보다 가까워요', () => {
    expect(net).toMatchObject({ size: SIZE, dim: 1280 });
    if (!net) return;
    const base = sceneVector(net, stripes(true, 20)) as Float32Array;
    expect(dot(base, base)).toBeCloseTo(1, 4);
    const shifted = sceneVector(net, stripes(true, 20, 4)) as Float32Array;
    const other = sceneVector(net, stripes(false, 7)) as Float32Array;
    expect(dot(base, shifted)).toBeGreaterThan(dot(base, other) + 0.2);
  });

  it('잘리거나 다른 파일이면 null이에요', () => {
    expect(parseSceneNet(model.slice(0, model.byteLength - 10))).toBeNull();
    expect(parseSceneNet(new TextEncoder().encode('<!doctype html><html></html>').buffer as ArrayBuffer)).toBeNull();
    expect(parseSceneNet(new ArrayBuffer(3))).toBeNull();
  });
});
