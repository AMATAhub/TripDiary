/** base64 문자열을 바이트로 바꿔요 (Hermes의 atob에 기대지 않으려고 직접 구현). */
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const LOOKUP = new Int16Array(128).fill(-1);
for (let i = 0; i < ALPHABET.length; i += 1) LOOKUP[ALPHABET.charCodeAt(i)] = i;

export function base64ByteLength(input: string): number {
  let padding = 0;
  if (input.endsWith('==')) padding = 2;
  else if (input.endsWith('=')) padding = 1;
  return Math.floor((input.length * 3) / 4) - padding;
}

/** target[offset..]에 바로 써요. 쓴 바이트 수를 돌려줘요. */
export function decodeBase64Into(input: string, target: Uint8Array, offset: number): number {
  let buffer = 0;
  let bits = 0;
  let written = 0;
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    const value = code < 128 ? LOOKUP[code] : -1;
    if (value < 0) continue; // '=', 줄바꿈 등은 건너뛰어요
    buffer = ((buffer << 6) | value) & 0xffffff;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      if (offset + written < target.length) target[offset + written] = (buffer >> bits) & 0xff;
      written += 1;
    }
  }
  return written;
}
