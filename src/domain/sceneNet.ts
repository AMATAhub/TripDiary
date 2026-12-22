/**
 * 사진 장면 특징을 뽑는 작은 이미지 모델 실행기 (순수 함수, 외부 라이브러리·네트워크 없음).
 *
 * 모델은 MobileNetV2(폭 0.35, 입력 160×160, ImageNet 학습값, Apache-2.0)에서 분류 층을 뺀 것이에요.
 * 학습값은 int8로 줄여 파일 하나(src/platform/models/scene-v1.bin, 약 440KB)에 담았고, 만드는 법은 docs/photo-scene-model.md에 있어요.
 * 결과는 길이 1인 벡터예요: 두 벡터의 내적이 클수록 비슷한 장면이에요(photoLook.ts가 써요).
 *
 * 파일 모양: 'TDS1' + 머리글 길이(uint32) + 머리글 JSON + float32(층마다 크기·치우침, 마지막에 평균 벡터) + int8 학습값.
 */

export interface SceneOp {
  /** c = 보통 합성곱(1×1 또는 3×3), d = 채널별 3×3 합성곱 */
  t: 'c' | 'd';
  /** 커널 한 변 */
  k: number;
  /** 보폭 */
  s: number;
  /** 들어오는·나가는 채널 수 */
  i: number;
  o: number;
  /** 1이면 0~6으로 자르기(ReLU6) */
  a: number;
  /** 1이면 이 묶음의 입력을 더해요(잔차 연결) */
  r: number;
}

export interface SceneNet {
  size: number;
  dim: number;
  layers: { op: SceneOp; weight: Float32Array; bias: Float32Array }[];
  mean: Float32Array;
}

const MAGIC = 'TDS1';
const MAX_DIM = 4096;

const positiveInt = (value: unknown, max: number): value is number => typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= max;

function validOp(op: unknown): op is SceneOp {
  if (typeof op !== 'object' || op === null) return false;
  const item = op as Partial<SceneOp>;
  return (item.t === 'c' || item.t === 'd') && (item.k === 1 || item.k === 3) && (item.s === 1 || item.s === 2) && positiveInt(item.i, MAX_DIM) && positiveInt(item.o, MAX_DIM);
}

const weightCount = (op: SceneOp) => (op.t === 'd' ? op.o * op.k * op.k : op.o * op.k * op.k * op.i);

/** 모델 파일 → 실행할 수 있는 모델. 모양이 틀리면 null (비교를 못 할 뿐 사진 정리는 계속돼요) */
export function parseSceneNet(buffer: ArrayBuffer): SceneNet | null {
  try {
    const bytes = new Uint8Array(buffer);
    if (bytes.length < 8 || String.fromCharCode(...bytes.subarray(0, 4)) !== MAGIC) return null;
    const headLength = new DataView(buffer).getUint32(4, true);
    const head = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + headLength))) as { size?: unknown; dim?: unknown; ops?: unknown };
    if (!positiveInt(head.size, 512) || !positiveInt(head.dim, MAX_DIM) || !Array.isArray(head.ops) || head.ops.length === 0 || !head.ops.every(validOp)) return null;
    const ops: SceneOp[] = head.ops;
    if ((ops.at(-1) as SceneOp).o !== head.dim) return null;
    const floats = ops.reduce((sum, op) => sum + op.o * 2, 0) + head.dim;
    const ints = ops.reduce((sum, op) => sum + weightCount(op), 0);
    const floatAt = 8 + headLength;
    const intAt = floatAt + floats * 4;
    if (intAt + ints !== bytes.length) return null;
    const values = new Float32Array(buffer.slice(floatAt, intAt));
    const packed = new Int8Array(buffer, intAt, ints);
    let f = 0;
    let q = 0;
    const layers = ops.map((op) => {
      const scale = values.subarray(f, f + op.o);
      const bias = values.slice(f + op.o, f + op.o * 2);
      f += op.o * 2;
      const per = weightCount(op) / op.o;
      const weight = new Float32Array(per * op.o);
      for (let c = 0; c < op.o; c += 1) {
        const unit = scale[c] as number;
        // 보통 합성곱은 [자리][들어온 채널][나갈 채널] 순서로 두어, 0인 입력을 건너뛰며 한 줄씩 더해요
        for (let w = 0; w < per; w += 1) weight[op.t === 'c' ? w * op.o + c : c * per + w] = (packed[q + c * per + w] as number) * unit;
      }
      q += per * op.o;
      return { op, weight, bias };
    });
    return { size: head.size, dim: head.dim, layers, mean: values.slice(f, f + head.dim) };
  } catch {
    return null;
  }
}

interface Grid {
  data: Float32Array;
  side: number;
  channels: number;
}

/** 앞쪽 여백: 보폭 2(짝수 변)는 뒤쪽에만, 보폭 1은 앞뒤 한 칸 (학습할 때와 같아요) */
const padBefore = (op: SceneOp, side: number) => (op.k === 1 ? 0 : op.s === 2 && side % 2 === 0 ? 0 : 1);

function plainConv(input: Grid, op: SceneOp, weight: Float32Array, bias: Float32Array): Grid {
  const { data, side, channels } = input;
  const out = Math.ceil(side / op.s);
  const pad = padBefore(op, side);
  const n = op.o;
  const result = new Float32Array(out * out * n);
  for (let y = 0; y < out; y += 1) {
    for (let x = 0; x < out; x += 1) {
      const at = (y * out + x) * n;
      for (let c = 0; c < n; c += 1) result[at + c] = bias[c] as number;
      for (let ky = 0; ky < op.k; ky += 1) {
        const sy = y * op.s + ky - pad;
        if (sy < 0 || sy >= side) continue;
        for (let kx = 0; kx < op.k; kx += 1) {
          const sx = x * op.s + kx - pad;
          if (sx < 0 || sx >= side) continue;
          const from = (sy * side + sx) * channels;
          const base = (ky * op.k + kx) * channels * n;
          for (let ci = 0; ci < channels; ci += 1) {
            const value = data[from + ci] as number;
            if (value === 0) continue;
            const row = base + ci * n;
            for (let c = 0; c < n; c += 1) (result[at + c] as number) += value * (weight[row + c] as number);
          }
        }
      }
    }
  }
  return { data: result, side: out, channels: n };
}

function depthConv(input: Grid, op: SceneOp, weight: Float32Array, bias: Float32Array): Grid {
  const { data, side, channels } = input;
  const out = Math.ceil(side / op.s);
  const pad = padBefore(op, side);
  const result = new Float32Array(out * out * channels);
  const per = op.k * op.k;
  for (let y = 0; y < out; y += 1) {
    for (let x = 0; x < out; x += 1) {
      const at = (y * out + x) * channels;
      for (let c = 0; c < channels; c += 1) result[at + c] = bias[c] as number;
      for (let ky = 0; ky < op.k; ky += 1) {
        const sy = y * op.s + ky - pad;
        if (sy < 0 || sy >= side) continue;
        for (let kx = 0; kx < op.k; kx += 1) {
          const sx = x * op.s + kx - pad;
          if (sx < 0 || sx >= side) continue;
          const from = (sy * side + sx) * channels;
          const w = ky * op.k + kx;
          for (let c = 0; c < channels; c += 1) (result[at + c] as number) += (data[from + c] as number) * (weight[c * per + w] as number);
        }
      }
    }
  }
  return { data: result, side: out, channels };
}

/** size×size RGBA 픽셀 → 장면 벡터(길이 1). 픽셀 수가 다르면 null */
export function sceneVector(net: SceneNet, rgba: ArrayLike<number>): Float32Array | null {
  const pixels = net.size * net.size;
  if (rgba.length !== pixels * 4) return null;
  const start = new Float32Array(pixels * 3);
  for (let i = 0; i < pixels; i += 1) {
    for (let c = 0; c < 3; c += 1) start[i * 3 + c] = Number(rgba[i * 4 + c]) / 127.5 - 1;
  }
  let grid: Grid = { data: start, side: net.size, channels: 3 };
  /** 잔차로 더할 값: 마지막 "줄이는 층"(자르기 없는 1×1)의 결과 */
  let skip: Float32Array | null = null;
  for (const { op, weight, bias } of net.layers) {
    if (op.i !== grid.channels) return null;
    grid = op.t === 'd' ? depthConv(grid, op, weight, bias) : plainConv(grid, op, weight, bias);
    const data = grid.data;
    if (op.a) {
      for (let i = 0; i < data.length; i += 1) {
        const value = data[i] as number;
        data[i] = value < 0 ? 0 : value > 6 ? 6 : value;
      }
      continue;
    }
    if (op.r && skip && skip.length === data.length) for (let i = 0; i < data.length; i += 1) (data[i] as number) += skip[i] as number;
    skip = data;
  }
  if (grid.channels !== net.dim) return null;
  const vector = new Float32Array(net.dim);
  for (let i = 0; i < grid.data.length; i += 1) (vector[i % net.dim] as number) += grid.data[i] as number;
  const cells = grid.side * grid.side;
  let length = 0;
  for (let c = 0; c < net.dim; c += 1) {
    const value = (vector[c] as number) / cells - (net.mean[c] as number);
    vector[c] = value;
    length += value * value;
  }
  length = Math.sqrt(length);
  if (!(length > 0) || !Number.isFinite(length)) return null;
  for (let c = 0; c < net.dim; c += 1) (vector[c] as number) /= length;
  return vector;
}
