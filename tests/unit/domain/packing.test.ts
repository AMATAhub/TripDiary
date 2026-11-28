import { describe, expect, it } from 'vitest';
import { PACK_CODE_PREFIX, addPackingItems, cleanItems, decodePackingText, encodePackingCode, packingProgress, removePackingItem, saveTemplate, togglePackingItem } from '@/domain/packing';
import { LIMITS, type PackingTemplate } from '@/domain/types';

const STAMP = '2026-11-27T00:00:00.000Z';

describe('공유 코드', () => {
  it('목록 → 코드 → 목록이 그대로 돌아와요 (한글·이모지 포함)', () => {
    const code = encodePackingCode({ name: '동남아 여행 필수품 리스트', items: ['여권', '선크림 🌞', '모기 기피제'] });
    expect(code.startsWith(PACK_CODE_PREFIX)).toBe(true);
    expect(decodePackingText(code)).toEqual({ name: '동남아 여행 필수품 리스트', items: ['여권', '선크림 🌞', '모기 기피제'] });
  });
  it('메신저에서 앞뒤에 글이 붙어도 코드만 읽어요', () => {
    const code = encodePackingCode({ name: '캠핑', items: ['텐트'] });
    expect(decodePackingText(`이거 써 봐!\n${code}\n고마워`)?.items).toEqual(['텐트']);
  });
  it('깨진 코드나 이상한 값은 읽지 않아요', () => {
    expect(decodePackingText(`${PACK_CODE_PREFIX}abc`)).toBeNull();
    const bad = PACK_CODE_PREFIX + btoa(JSON.stringify({ n: 'x', i: [123] })).replace(/=+$/, '');
    expect(decodePackingText(bad)).toBeNull();
    expect(decodePackingText('   ')).toBeNull();
  });
  it('코드가 아니면 한 줄에 하나씩 쓴 목록으로 읽어요 (글머리표·체크 표시 정리, 중복 제거)', () => {
    expect(decodePackingText('- 여권\n• 충전기\n[x] 우산\n1. 여권\n\n')?.items).toEqual(['여권', '충전기', '우산']);
  });
});

describe('체크리스트', () => {
  it('추가·체크·지우기·진행률', () => {
    const { items, added } = addPackingItems([], ['여권', '여권 ', '충전기']);
    expect(added).toBe(2);
    const checked = togglePackingItem(items, items[0]!.id);
    expect(packingProgress(checked)).toEqual({ done: 1, total: 2 });
    expect(removePackingItem(checked, items[1]!.id)).toHaveLength(1);
    expect(addPackingItems(checked, ['여권']).added).toBe(0);
  });
  it('항목은 최대 개수까지만', () => {
    expect(cleanItems(Array.from({ length: LIMITS.maxPackingItems + 10 }, (_, i) => `물건 ${i}`))).toHaveLength(LIMITS.maxPackingItems);
  });
});

describe('저장한 목록 (최대 5개)', () => {
  it('저장 · 같은 이름은 덮어쓰기 · 5개가 차면 full', () => {
    let templates: PackingTemplate[] = [];
    for (let i = 0; i < LIMITS.maxPackingTemplates; i += 1) templates = saveTemplate(templates, `목록 ${i}`, ['여권'], STAMP).templates;
    expect(templates).toHaveLength(5);
    expect(saveTemplate(templates, '새 목록', ['여권'], STAMP).result).toBe('full');
    const replaced = saveTemplate(templates, '목록 0', ['여권', '우산'], STAMP);
    expect(replaced.result).toBe('replaced');
    expect(replaced.templates[0]?.items).toEqual(['여권', '우산']);
    expect(saveTemplate([], '빈 목록', [], STAMP).result).toBe('empty');
  });
});
