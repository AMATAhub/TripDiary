/**
 * 번역 어댑터. 화면은 `translate()`와 URL 만들기 함수만 써요.
 *
 * 지금은 번역 서비스를 아직 정하지 않았어요(조사: docs/research/translation-providers.md — Google Cloud Translation 1순위, Azure 2순위).
 * 그래서 기본 제공자는 'external'이에요: 앱이 번역을 하지 않고(`not-connected`), 화면이 번역 사이트(Papago·Google 번역)를
 * 새 탭으로 열어 주고 사람이 결과를 붙여 넣어요. 앱이 글을 자동으로 보내는 일은 없어요.
 *
 * ── 서버 함수를 붙이는 방법 (아직 만들지 않았어요) ──
 * 1. `api/translate.ts`(Vercel Serverless Function)를 만들어요. 요청: POST JSON `{ text, from, to }`, 응답: `{ text }`.
 * 2. 번역 서비스 키는 Vercel 프로젝트의 서버 환경 변수(예: `TRANSLATE_API_KEY`)에만 둬요. `VITE_` 접두사 금지(번들에 노출됨),
 *    브라우저에서 번역 서비스를 직접 부르지 않아요. 키 값은 채팅에 붙여 넣지 않고 보안 입력 폼으로만 받아요.
 * 3. 함수 안에서 제공자 어댑터(Google Basic v2 / Azure …)를 한 곳에서 고르게 해요 — 제공자를 바꿔도 이 파일과 화면은 그대로예요.
 * 4. 함수가 막아야 할 것: 글자 수 상한(`MAX_TRANSLATE_CHARS`, 초과하면 413), 허용 언어 쌍(`languages.ts`의 코드만, 아니면 400),
 *    요청 빈도 제한(IP·시간당, 초과하면 429), 같은 문장 캐시, 본문·번역문을 로그에 남기지 않기(개인 메모일 수 있어요).
 *    번역 서비스가 출처 표기를 요구하면 화면의 "기계 번역" 표시가 그 역할을 해요(약관 확인 필요).
 * 5. 켜는 법: 배포 환경에 `VITE_TRANSLATE_ENDPOINT=/api/translate`를 넣고 다시 빌드하면 'api' 제공자가 기본이 돼요.
 *    같은 출처 요청이라 CSP `connect-src 'self'`로 충분해요(vercel.json은 바꾸지 않아요).
 *
 * 응답 약속(함수가 지켜야 해요): 200 `{text: string}` · 413 너무 김 · 400 지원 안 함 · 501/404 아직 연결 안 됨 · 그 밖(429·5xx·연결 실패)은 network.
 */
import { languageByCode } from '@/domain/languages';

/** 한 번에 보낼 수 있는 글자 수. 번역 사이트 주소(URL)에 글이 들어가므로 짧게 잡아요. */
export const MAX_TRANSLATE_CHARS = 500;

export type TranslateFailReason = 'not-connected' | 'network' | 'too-long' | 'unsupported';
export type TranslateResult = { ok: true; text: string; provider: string } | { ok: false; reason: TranslateFailReason };

export interface TranslateProvider {
  id: string;
  /** 앱 안에서 바로 번역할 수 있는 제공자인지 (external은 false) */
  isConnected(): boolean;
  translate(text: string, from: string, to: string): Promise<TranslateResult>;
}

/** 번역 사이트를 새 탭으로 여는 방식. 앱은 아무것도 보내지 않으니 항상 not-connected예요. */
export const externalProvider: TranslateProvider = {
  id: 'external',
  isConnected: () => false,
  translate: async () => ({ ok: false, reason: 'not-connected' }),
};

/** 서버 함수(`/api/translate`)로 보내는 제공자. 엔드포인트가 정해졌을 때만 켜져요. */
export function createApiProvider(endpoint: string, fetchImpl: typeof fetch = (...args) => fetch(...args)): TranslateProvider {
  return {
    id: 'api',
    isConnected: () => endpoint.length > 0,
    async translate(text, from, to) {
      if (!endpoint) return { ok: false, reason: 'not-connected' };
      try {
        const response = await fetchImpl(endpoint, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ text, from, to }),
          credentials: 'omit',
          referrerPolicy: 'no-referrer',
        });
        if (response.status === 413) return { ok: false, reason: 'too-long' };
        if (response.status === 400) return { ok: false, reason: 'unsupported' };
        if (response.status === 404 || response.status === 501) return { ok: false, reason: 'not-connected' };
        if (!response.ok) return { ok: false, reason: 'network' };
        const body: unknown = await response.json();
        const translated = typeof body === 'object' && body !== null && 'text' in body ? (body as { text: unknown }).text : undefined;
        if (typeof translated !== 'string' || translated.trim() === '') return { ok: false, reason: 'network' };
        return { ok: true, text: translated.trim(), provider: 'api' };
      } catch {
        return { ok: false, reason: 'network' };
      }
    },
  };
}

// ───────────── 제공자 등록 ─────────────

const registry = new Map<string, TranslateProvider>([[externalProvider.id, externalProvider]]);

const endpoint = (): string => {
  const value: unknown = import.meta.env?.VITE_TRANSLATE_ENDPOINT;
  return typeof value === 'string' ? value.trim() : '';
};

let activeId: string | undefined;

export function registerTranslateProvider(provider: TranslateProvider): void {
  registry.set(provider.id, provider);
}

export function setActiveTranslateProvider(id: string | undefined): void {
  activeId = id;
}

/** 지금 쓰는 제공자: 직접 고른 것 → `VITE_TRANSLATE_ENDPOINT`가 있으면 api → external */
export function getTranslateProvider(): TranslateProvider {
  if (activeId) {
    const chosen = registry.get(activeId);
    if (chosen) return chosen;
  }
  const url = endpoint();
  if (url) {
    const existing = registry.get('api');
    if (existing) return existing;
    const created = createApiProvider(url);
    registry.set('api', created);
    return created;
  }
  return externalProvider;
}

/** 앱 안에서 바로 번역할 수 있는지 (false면 화면이 번역 사이트로 안내해요) */
export function isTranslateConnected(): boolean {
  return getTranslateProvider().isConnected();
}

/** 번역해 달라는 명시적 동작에서만 불러요. 글을 입력하는 중에는 부르지 않아요. */
export async function translate(text: string, from: string, to: string): Promise<TranslateResult> {
  const clean = text.trim();
  if (!clean || from === to || !languageByCode(from) || !languageByCode(to)) return { ok: false, reason: 'unsupported' };
  if (clean.length > MAX_TRANSLATE_CHARS) return { ok: false, reason: 'too-long' };
  const provider = getTranslateProvider();
  if (!provider.isConnected()) return { ok: false, reason: 'not-connected' };
  return provider.translate(clean, from, to);
}

// ───────────── 번역 사이트 주소 ─────────────

function usable(text: string, from: string, to: string): string | null {
  const clean = text.trim();
  if (!clean || clean.length > MAX_TRANSLATE_CHARS || from === to) return null;
  return clean;
}

/** Papago 웹: 원문·언어를 채운 주소. Papago가 지원하지 않는 언어이거나 글이 비었거나 너무 길면 null. */
export function papagoUrl(text: string, from: string, to: string): string | null {
  const clean = usable(text, from, to);
  const source = languageByCode(from)?.papago;
  const target = languageByCode(to)?.papago;
  if (!clean || !source || !target) return null;
  return `https://papago.naver.com/?sk=${encodeURIComponent(source)}&tk=${encodeURIComponent(target)}&st=${encodeURIComponent(clean)}`;
}

/** Google 번역 웹: 원문·언어를 채운 주소. 모르는 언어이거나 글이 비었거나 너무 길면 null. */
export function googleTranslateUrl(text: string, from: string, to: string): string | null {
  const clean = usable(text, from, to);
  const source = languageByCode(from)?.google;
  const target = languageByCode(to)?.google;
  if (!clean || !source || !target) return null;
  return `https://translate.google.com/?sl=${encodeURIComponent(source)}&tl=${encodeURIComponent(target)}&text=${encodeURIComponent(clean)}&op=translate`;
}
