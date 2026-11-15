import { describe, expect, it } from 'vitest';
import { coverSources } from '@/ui/Cover';
import { DETAIL_ZOOM, estimateLabelWidth, labelAttrs, mainClusterPoints, needsDetailedMap, placeLabels } from '@/ui/WorldMap';

describe('Cover 크기별 후보', () => {
  it('크기 변형이 있는 정적 사진은 srcset을 붙이고, lazy면 sizes="auto"로 브라우저가 재게 해요', () => {
    expect(coverSources('/img/kyoto-a.webp', 'full', true)).toEqual({
      src: '/img/kyoto-a.webp',
      srcSet: '/img/kyoto-a-480.webp 480w, /img/kyoto-a-720.webp 720w, /img/kyoto-a.webp 900w',
      sizes: 'auto, 100vw',
    });
    expect(coverSources('/img/kyoto-b.webp', 'thumb', true).srcSet).toBe('/img/kyoto-b-thumb.webp 160w, /img/kyoto-b-480.webp 480w, /img/kyoto-b-720.webp 720w, /img/kyoto-b.webp 900w');
  });
  it('eager는 부르는 쪽 sizes를 그대로 써요 (없으면 100vw)', () => {
    expect(coverSources('/img/kyoto-a.webp', 'full', false, '270px').sizes).toBe('270px');
    expect(coverSources('/img/kyoto-a.webp', 'full', false).sizes).toBe('100vw');
  });
  it('변형이 없는 사진(blob·배경)은 그대로', () => {
    expect(coverSources('blob:http://x/1', 'full', true)).toEqual({ src: 'blob:http://x/1' });
    expect(coverSources('/bg/sea-1280.webp', 'full', false)).toEqual({ src: '/bg/sea-1280.webp' });
  });
});

describe('세계지도 상세도', () => {
  const available = new Set(['250', '380', '724', '392']);
  it('1:110m에 없는 나라(싱가포르 등)가 있으면 바로 1:50m', () => {
    expect(needsDetailedMap({ zoom: 1, codes: ['250', '702'], available })).toBe(true);
  });
  it('그 밖에는 충분히 확대됐을 때만', () => {
    expect(needsDetailedMap({ zoom: 1, codes: ['250', '392'], available })).toBe(false);
    expect(needsDetailedMap({ zoom: DETAIL_ZOOM, codes: ['250'], available })).toBe(true);
    expect(needsDetailedMap({ zoom: DETAIL_ZOOM - 0.01, codes: [''], available })).toBe(false);
  });
});

describe('도시 이름 놓기 (P30)', () => {
  // 실제 유럽 데모와 같은 배치: 파리·니스·밀라노·바르셀로나·로마가 화면에서 수십 px 안에 모여 있어요.
  const europe = [
    { name: '바르셀로나', x: 124, y: 343 },
    { name: '로마', x: 205, y: 338 },
    { name: '밀라노', x: 178, y: 300 },
    { name: '교토', x: 1153, y: 405 },
    { name: '파리', x: 127, y: 262 },
    { name: '니스', x: 164, y: 318 },
  ];
  const boxOf = (label: ReturnType<typeof placeLabels>[number]) => {
    const width = estimateLabelWidth(label.name);
    const attrs = labelAttrs(label.side ?? 'right');
    const x1 = attrs.textAnchor === 'start' ? label.x + attrs.x : attrs.textAnchor === 'end' ? label.x + attrs.x - width : label.x + attrs.x - width / 2;
    return { x1, x2: x1 + width, y1: label.y + attrs.y - 11, y2: label.y + attrs.y + 2 };
  };

  it('보이는 이름끼리, 그리고 이름과 다른 점이 겹치지 않아요', () => {
    const placed = placeLabels(europe);
    const shown = placed.filter((label) => label.side);
    expect(shown.length).toBeGreaterThanOrEqual(5);
    for (const [index, a] of shown.entries()) {
      const box = boxOf(a);
      for (const b of shown.slice(index + 1)) {
        const other = boxOf(b);
        const overlap = box.x1 < other.x2 && other.x1 < box.x2 && box.y1 < other.y2 && other.y1 < box.y2;
        expect(overlap, `${a.name}(${a.side}) ↔ ${b.name}(${b.side})`).toBe(false);
      }
      for (const dot of europe) {
        if (dot.name === a.name) continue;
        const hit = dot.x + 4 > box.x1 && dot.x - 4 < box.x2 && dot.y + 4 > box.y1 && dot.y - 4 < box.y2;
        expect(hit, `${a.name} 이름이 ${dot.name} 점을 덮어요`).toBe(false);
      }
    }
  });

  it('오른쪽이 막히면 다른 자리를 써요. 네 자리 모두 막히면 이름만 숨겨요', () => {
    const crowded = [
      { name: '가', x: 100, y: 100 },
      { name: '나', x: 112, y: 100 },
    ];
    const placed = placeLabels(crowded);
    expect(placed[0]?.side).not.toBe('right');
    const boxed = placeLabels([{ name: '아주아주긴도시이름', x: 50, y: 50 }], { x1: 40, y1: 40, x2: 60, y2: 60 });
    expect(boxed[0]?.side).toBeNull();
  });

  it('화면 가장자리 도시는 안쪽으로 이름을 놓아요', () => {
    const placed = placeLabels([{ name: '교토', x: 395, y: 100 }], { x1: 0, y1: 0, x2: 400, y2: 200 });
    expect(placed[0]?.side).toBe('left');
  });

  it('같은 입력이면 같은 결과', () => {
    expect(placeLabels(europe)).toEqual(placeLabels(europe));
  });
});

describe('홈 지도 처음 범위 (H-3)', () => {
  const paris = { code: '250', lat: 48.86, lng: 2.35 };
  const nice = { code: '250', lat: 43.7, lng: 7.27 };
  const rome = { code: '380', lat: 41.9, lng: 12.5 };
  const milan = { code: '380', lat: 45.46, lng: 9.19 };
  const barcelona = { code: '724', lat: 41.39, lng: 2.17 };
  const kyoto = { code: '392', lat: 35.01, lng: 135.77 };
  it('한데 모여 있으면 전부', () => {
    expect(mainClusterPoints([paris, rome, barcelona])).toEqual([paris, rome, barcelona]);
  });
  it('한 나라만 멀리 있으면 나라가 많은 무리(유럽)에 맞춰요', () => {
    expect(mainClusterPoints([kyoto, paris, nice, rome, milan, barcelona])).toEqual([paris, nice, rome, milan, barcelona]);
  });
  it('나라 수가 같으면 도시가 많은 무리, 그것도 같으면 먼저 나온 무리', () => {
    const tokyo = { code: '392', lat: 35.68, lng: 139.69 };
    expect(mainClusterPoints([paris, kyoto, tokyo])).toEqual([kyoto, tokyo]);
    expect(mainClusterPoints([paris, kyoto])).toEqual([paris]);
  });
  it('점이 없거나 하나면 그대로', () => {
    expect(mainClusterPoints([])).toEqual([]);
    expect(mainClusterPoints([kyoto])).toEqual([kyoto]);
  });
});
