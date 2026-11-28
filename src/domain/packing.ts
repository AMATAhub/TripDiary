/**
 * 준비물 체크리스트 (순수 함수, React·저장소 없음).
 * - 여행마다 trip.packing에 항목을 두고 체크(done)해요.
 * - 목록을 이름 붙여 저장(최대 5개, preferences.packingTemplates)하고 다른 여행에 꺼내 써요.
 * - 공유 코드: `TRIPDIARY-PACK1:` + base64url(UTF-8 JSON {n: 이름, i: 항목[]}). 남이 준 값이라 읽을 때 반드시 검증해요.
 *   코드가 아니면 한 줄에 하나씩 쓴 글(메모장 목록)로도 읽어요.
 */
import { z } from 'zod';
import { LIMITS, newId, type PackingItem, type PackingTemplate } from './types';

export const PACK_CODE_PREFIX = 'TRIPDIARY-PACK1:';

const sharedListSchema = z.object({
  n: z.string().trim().min(1).max(LIMITS.packingTemplateName),
  i: z.array(z.string().trim().min(1).max(LIMITS.packingItem)).min(1).max(LIMITS.maxPackingItems),
});

export interface SharedPackingList {
  name: string;
  items: string[];
}

const key = (text: string) => text.normalize('NFKC').replace(/\s+/g, ' ').trim().toLocaleLowerCase('ko-KR');

/** 앞뒤 공백·글머리표를 정리하고 같은 항목(대소문자·띄어쓰기만 다른 것)은 한 번만 */
export function cleanItems(lines: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of lines) {
    const text = raw
      .replace(/^\s*(?:[-*•·▪◦]|\[[ xX✓]?\]|\d+[.)])\s*/, '')
      .trim()
      .slice(0, LIMITS.packingItem);
    if (!text || seen.has(key(text))) continue;
    seen.add(key(text));
    out.push(text);
    if (out.length >= LIMITS.maxPackingItems) break;
  }
  return out;
}

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(code: string): string {
  const base = code.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(base + '='.repeat((4 - (base.length % 4)) % 4));
  return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(binary, (char) => char.charCodeAt(0)));
}

/** 목록 → 공유 코드 (복사해서 메신저 등에 붙여 넣어요) */
export function encodePackingCode(list: SharedPackingList): string {
  const items = cleanItems(list.items);
  const name = list.name.trim().slice(0, LIMITS.packingTemplateName) || '준비물';
  return PACK_CODE_PREFIX + toBase64Url(JSON.stringify({ n: name, i: items }));
}

/**
 * 붙여 넣은 글 → 목록. 공유 코드가 들어 있으면 그 코드를, 아니면 줄마다 한 항목으로 읽어요.
 * 읽을 수 없으면 null (코드가 깨졌거나 항목이 없어요).
 */
export function decodePackingText(text: string): SharedPackingList | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const at = trimmed.indexOf(PACK_CODE_PREFIX);
  if (at >= 0) {
    const code = trimmed.slice(at + PACK_CODE_PREFIX.length).match(/^[A-Za-z0-9_-]+/)?.[0] ?? '';
    if (!code || code.length > 40_000) return null;
    try {
      const parsed = sharedListSchema.safeParse(JSON.parse(fromBase64Url(code)));
      if (!parsed.success) return null;
      const items = cleanItems(parsed.data.i);
      return items.length > 0 ? { name: parsed.data.n, items } : null;
    } catch {
      return null;
    }
  }
  const items = cleanItems(trimmed.split(/\r?\n/));
  return items.length > 0 ? { name: '붙여 넣은 목록', items } : null;
}

/** 항목 추가 (이미 있는 이름은 건너뛰어요). 몇 개를 새로 넣었는지도 알려줘요. */
export function addPackingItems(current: readonly PackingItem[], texts: readonly string[]): { items: PackingItem[]; added: number } {
  const have = new Set(current.map((item) => key(item.text)));
  const next = [...current];
  let added = 0;
  for (const text of cleanItems(texts)) {
    if (have.has(key(text)) || next.length >= LIMITS.maxPackingItems) continue;
    have.add(key(text));
    next.push({ id: newId('pk'), text, done: false });
    added += 1;
  }
  return { items: next, added };
}

export function togglePackingItem(current: readonly PackingItem[], id: string): PackingItem[] {
  return current.map((item) => (item.id === id ? { ...item, done: !item.done } : item));
}

export function removePackingItem(current: readonly PackingItem[], id: string): PackingItem[] {
  return current.filter((item) => item.id !== id);
}

export function packingProgress(items: readonly PackingItem[]): { done: number; total: number } {
  return { done: items.filter((item) => item.done).length, total: items.length };
}

/**
 * 목록을 이름 붙여 저장. 같은 이름이 있으면 덮어써요. 5개가 꽉 찼고 새 이름이면 'full'.
 */
export function saveTemplate(templates: readonly PackingTemplate[], name: string, items: readonly string[], stamp: string): { templates: PackingTemplate[]; result: 'saved' | 'replaced' | 'full' | 'empty' } {
  const clean = cleanItems(items);
  const title = name.trim().slice(0, LIMITS.packingTemplateName);
  if (!title || clean.length === 0) return { templates: [...templates], result: 'empty' };
  const existing = templates.find((template) => key(template.name) === key(title));
  if (existing) {
    return { templates: templates.map((template) => (template.id === existing.id ? { ...template, name: title, items: clean, updatedAt: stamp } : template)), result: 'replaced' };
  }
  if (templates.length >= LIMITS.maxPackingTemplates) return { templates: [...templates], result: 'full' };
  return { templates: [...templates, { id: newId('pt'), name: title, items: clean, updatedAt: stamp }], result: 'saved' };
}

/** 처음 쓰는 사람을 위한 기본 목록 (저장 개수에 들어가지 않아요) */
export const STARTER_LISTS: readonly SharedPackingList[] = [
  { name: '기본 필수품', items: ['여권', '항공권·예약 확인서', '지갑·카드', '현지 통화', '휴대폰 충전기', '보조배터리', '멀티 어댑터', '상비약', '세면도구', '여벌 옷'] },
  { name: '동남아 여행 필수품', items: ['여권(유효기간 6개월 이상)', '선크림', '모기 기피제', '얇은 긴팔', '샌들', '수영복', '방수팩', '우산·우비', '물티슈', '지사제'] },
];
