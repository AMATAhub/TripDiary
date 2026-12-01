/**
 * assetUrlOf: `asset:` 참조는 이 사이트의 /img/·/bg/ 정적 파일만 받아요.
 * 같이 쓰는 여행은 다른 멤버가 쓴 값이라, 바깥 주소를 넣어도 그 주소로 이미지를 받지 않아야 해요.
 */
import { describe, expect, it } from 'vitest';
import { assetUrlOf } from '@/data/hooks';

describe('assetUrlOf', () => {
  it('앱이 쓰는 정적 파일 주소는 그대로', () => {
    expect(assetUrlOf('asset:/img/kyoto-a.webp')).toBe('/img/kyoto-a.webp');
    expect(assetUrlOf('asset:/img/places/bohol-chocolate-hills.jpg')).toBe('/img/places/bohol-chocolate-hills.jpg');
    expect(assetUrlOf('asset:/bg/sea-1280.webp')).toBe('/bg/sea-1280.webp');
  });

  it.each([
    'asset:https://evil.example/x.png',
    'asset://evil.example/x.png',
    'asset:/img//evil.example/x.png',
    'asset:/img/../api/flight',
    'asset:/api/flight',
    'asset:img/kyoto-a.webp',
    'asset:/img/x.webp?track=1',
    'asset:/img/x.webp#a',
    'asset:/img/a b.webp',
    'asset:javascript:alert(1)',
    'asset:',
    `asset:/img/${'a'.repeat(200)}.webp`,
    'photo:/img/kyoto-a.webp',
  ])('바깥 주소·이상한 경로는 null: %s', (ref) => {
    expect(assetUrlOf(ref)).toBeNull();
  });
});
