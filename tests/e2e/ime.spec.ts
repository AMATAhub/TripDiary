import type { CDPSession, Locator, Page } from '@playwright/test';
import { expect, flushStore, nextFrames, openWith, test } from './fixtures';

/**
 * 한글 IME(조합) 입력 E2E — Chromium 전용.
 *
 * Chrome DevTools Protocol로 실제 2벌식 한글 입력기처럼 입력해요.
 *   - 자모를 칠 때마다 `Input.dispatchKeyEvent`(keyCode 229, key "Process") + `Input.imeSetComposition`
 *   - 음절이 확정되면(다음 글자가 이어 붙을 수 없을 때) `Input.insertText`로 확정하고 새 조합을 시작
 *   - 조합 중 Enter는 Chrome이 보내는 모양(key "Enter", keyCode 229, isComposing)으로 보낸 뒤 IME가 조합을 확정
 * 이 방식이 증명하지 못하는 것(실제 OS 입력기, 모바일 키보드, 후보창, Safari/Firefox 이벤트 순서)은
 * 최종 보고에 따로 적어요.
 */

// ───────────── 2벌식 조합기 ─────────────

const CHO = ['ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
const JUNG = ['ㅏ', 'ㅐ', 'ㅑ', 'ㅒ', 'ㅓ', 'ㅔ', 'ㅕ', 'ㅖ', 'ㅗ', 'ㅘ', 'ㅙ', 'ㅚ', 'ㅛ', 'ㅜ', 'ㅝ', 'ㅞ', 'ㅟ', 'ㅠ', 'ㅡ', 'ㅢ', 'ㅣ'];
const JONG = ['', 'ㄱ', 'ㄲ', 'ㄳ', 'ㄴ', 'ㄵ', 'ㄶ', 'ㄷ', 'ㄹ', 'ㄺ', 'ㄻ', 'ㄼ', 'ㄽ', 'ㄾ', 'ㄿ', 'ㅀ', 'ㅁ', 'ㅂ', 'ㅄ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];

/** 겹모음·겹받침을 낱자 두 개로 */
const SPLIT_JUNG: Record<string, [string, string]> = { ㅘ: ['ㅗ', 'ㅏ'], ㅙ: ['ㅗ', 'ㅐ'], ㅚ: ['ㅗ', 'ㅣ'], ㅝ: ['ㅜ', 'ㅓ'], ㅞ: ['ㅜ', 'ㅔ'], ㅟ: ['ㅜ', 'ㅣ'], ㅢ: ['ㅡ', 'ㅣ'] };
const SPLIT_JONG: Record<string, [string, string]> = {
  ㄳ: ['ㄱ', 'ㅅ'], ㄵ: ['ㄴ', 'ㅈ'], ㄶ: ['ㄴ', 'ㅎ'], ㄺ: ['ㄹ', 'ㄱ'], ㄻ: ['ㄹ', 'ㅁ'], ㄼ: ['ㄹ', 'ㅂ'],
  ㄽ: ['ㄹ', 'ㅅ'], ㄾ: ['ㄹ', 'ㅌ'], ㄿ: ['ㄹ', 'ㅍ'], ㅀ: ['ㄹ', 'ㅎ'], ㅄ: ['ㅂ', 'ㅅ'],
};
const JOIN_JUNG = new Map(Object.entries(SPLIT_JUNG).map(([joined, [a, b]]) => [a + b, joined]));
const JOIN_JONG = new Map(Object.entries(SPLIT_JONG).map(([joined, [a, b]]) => [a + b, joined]));

const isSyllable = (ch: string) => ch >= '가' && ch <= '힣';
const isConsonant = (jamo: string) => CHO.includes(jamo);
const isVowel = (jamo: string) => JUNG.includes(jamo) && !(jamo in SPLIT_JUNG);

/** 글자 하나를 키 입력(낱자) 순서로 */
function keystrokes(text: string): string[] {
  const keys: string[] = [];
  for (const ch of text) {
    if (!isSyllable(ch)) {
      keys.push(...(SPLIT_JUNG[ch] ?? [ch]));
      continue;
    }
    const code = ch.charCodeAt(0) - 0xac00;
    const cho = CHO[Math.floor(code / 588)] as string;
    const jung = JUNG[Math.floor((code % 588) / 28)] as string;
    const jong = JONG[code % 28] as string;
    keys.push(cho, ...(SPLIT_JUNG[jung] ?? [jung]));
    if (jong) keys.push(...(SPLIT_JONG[jong] ?? [jong]));
  }
  return keys;
}

interface Syllable {
  l?: string;
  v?: string;
  t?: string;
}

function render({ l, v, t }: Syllable): string {
  if (l && v) return String.fromCharCode(0xac00 + (CHO.indexOf(l) * 21 + JUNG.indexOf(v)) * 28 + JONG.indexOf(t ?? ''));
  return l ?? v ?? '';
}

/** 키 한 번을 칠 때 입력기가 하는 일: 앞 음절을 확정(commit)하고, 지금 조합 중인 글자(composing)를 바꿔요. */
export interface ImeStep {
  key: string;
  commit: string;
  composing: string;
}

/** 입력 문자열 전체를 키 입력 단계로 풀어요. 한글이 아닌 글자(공백·숫자·쉼표 등)는 조합을 확정하고 그대로 들어가요. */
export function composeSteps(text: string): ImeStep[] {
  const steps: ImeStep[] = [];
  let s: Syllable = {};
  for (const key of keystrokes(text)) {
    let commit = '';
    if (isConsonant(key) || isVowel(key)) {
      if (isConsonant(key)) {
        if (!s.l && !s.v) s = { l: key };
        else if (!s.v || !s.l) {
          commit = render(s);
          s = { l: key };
        } else if (!s.t) {
          if (JONG.includes(key)) s = { ...s, t: key };
          else {
            commit = render(s);
            s = { l: key };
          }
        } else {
          const joined = JOIN_JONG.get(s.t + key);
          if (joined) s = { ...s, t: joined };
          else {
            commit = render(s);
            s = { l: key };
          }
        }
      } else if (!s.l && !s.v) s = { v: key };
      else if (s.l && !s.v) s = { ...s, v: key };
      else if (!s.t) {
        const joined = JOIN_JUNG.get((s.v ?? '') + key);
        if (joined) s = { ...s, v: joined };
        else {
          commit = render(s);
          s = { v: key };
        }
      } else {
        // 받침이 다음 음절의 첫소리로 넘어가요: 닭+ㅣ → 달 + 기
        const split = SPLIT_JONG[s.t];
        const keep = split ? { ...s, t: split[0] } : { ...s, t: undefined };
        commit = render(keep);
        s = { l: split ? split[1] : s.t, v: key };
      }
      steps.push({ key, commit, composing: render(s) });
    } else {
      // 공백·숫자·기호·로마자: 조합 중인 글자를 확정하고 그 글자를 넣어요
      steps.push({ key, commit: render(s) + key, composing: '' });
      s = {};
    }
  }
  return steps;
}

/** Enter를 조합 중에 누르는 방식 */
export type EnterMode =
  /** Chrome(Windows·macOS): key "Enter", keyCode 229, isComposing true */
  | 'chrome'
  /** keyCode 13이 그대로 오고 isComposing만 true인 경우 */
  | 'isComposing'
  /** Safari 순서: 조합이 먼저 확정된 뒤(isComposing false) keyCode 229인 Enter가 와요 */
  | 'safari';

export const ENTER_MODES: EnterMode[] = ['chrome', 'isComposing', 'safari'];

interface TypeOptions {
  /** 마지막 글자를 조합 중인 채로 Enter를 눌러요. 이어서 IME가 조합을 확정해요. */
  enterWhileComposing?: EnterMode;
  /** 조합 상태가 바뀔 때마다 확정 없이 Enter 키다운(229)을 한 번씩 보내요 */
  enterEveryStep?: boolean;
  /** 입력 뒤 조합을 확정하지 않고 남겨 둬요 (blur 등을 따로 시험할 때) */
  leaveComposing?: boolean;
}

class Ime {
  constructor(
    readonly page: Page,
    readonly cdp: CDPSession,
  ) {}

  private async keyDown229(key: string, code: string) {
    await this.cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key, code, windowsVirtualKeyCode: 229, nativeVirtualKeyCode: 229 });
  }

  private async keyUp(key: string, code: string, vk: number) {
    await this.cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  }

  /** 지금 조합 중인 글자를 확정해요 (IME가 하는 일) */
  async commit(text: string) {
    await this.cdp.send('Input.insertText', { text });
  }

  private async setComposing(text: string) {
    await this.cdp.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
  }

  /** 조합 중 Enter 한 번 (확정 없음) */
  private async enterKeyDuringComposition(mode: EnterMode) {
    if (mode === 'isComposing') {
      await this.cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
      await this.keyUp('Enter', 'Enter', 13);
    } else {
      await this.keyDown229('Enter', 'Enter');
      await this.keyUp('Enter', 'Enter', 13);
    }
  }

  /**
   * 입력창을 눌러 포커스를 준 뒤 한글을 음절 단위 조합으로 입력해요.
   * 끝나면 마지막 글자는 (leaveComposing이 아니면) 확정돼 있어요.
   */
  async type(target: Locator, text: string, options: TypeOptions = {}) {
    await target.click();
    await expect(target).toBeFocused();
    await this.typeFocused(text, options);
  }

  async typeFocused(text: string, options: TypeOptions = {}) {
    let composing = '';
    for (const step of composeSteps(text)) {
      if (!isConsonant(step.key) && !isVowel(step.key)) {
        if (composing) await this.commit(composing);
        composing = '';
        // 공백·쉼표 등 한글이 아닌 글자는 실제 키보드 이벤트로 (조합은 위에서 확정했어요)
        await this.page.keyboard.type(step.key);
        continue;
      }
      await this.keyDown229('Process', 'KeyA');
      if (step.commit) await this.commit(step.commit);
      await this.setComposing(step.composing);
      await this.keyUp('a', 'KeyA', 65);
      composing = step.composing;
      if (options.enterEveryStep) await this.enterKeyDuringComposition('chrome');
    }
    if (options.leaveComposing || !composing) return;
    if (options.enterWhileComposing === 'safari') {
      await this.commit(composing);
      await this.keyDown229('Enter', 'Enter');
      await this.keyUp('Enter', 'Enter', 13);
    } else if (options.enterWhileComposing) {
      await this.enterKeyDuringComposition(options.enterWhileComposing);
      await this.commit(composing);
    } else {
      await this.commit(composing);
    }
  }

  /** 조합이 끝난 뒤의 진짜 Enter (keydown·keypress·keyup) */
  async enter() {
    await this.page.keyboard.press('Enter');
  }
}

async function newIme(page: Page): Promise<Ime> {
  return new Ime(page, await page.context().newCDPSession(page));
}

// ───────────── 조합기 자체 검증 (브라우저 없이) ─────────────

test.describe('한글 조합기 (시험 도구 자체 검증)', () => {
  const finalText = (text: string) => {
    let out = '';
    let composing = '';
    for (const step of composeSteps(text)) {
      out += step.commit;
      composing = step.composing;
    }
    return out + composing;
  };

  test('음절·겹받침·겹모음·공백이 원래 글자로 다시 합쳐져요', () => {
    for (const word of ['교토 단풍', '닭갈비', '읽다', '값어치', '과일 와인', '의자 위', '꽃길 쌍둥이', '먹어요 11월', '한글 abc', '달기']) {
      expect(finalText(word), word).toBe(word);
    }
  });

  test('2벌식처럼 단계를 밟아요: 교 → 굩 → 교 + 토', () => {
    expect(composeSteps('교토').map((s) => `${s.commit}|${s.composing}`)).toEqual(['|ㄱ', '|교', '|굩', '교|토']);
  });

  test('겹받침 뒤에 모음이 오면 받침 하나가 다음 음절로 넘어가요: 닭 + ㅣ → 달 + 기', () => {
    expect(composeSteps('달기').map((s) => `${s.commit}|${s.composing}`)).toEqual(['|ㄷ', '|다', '|달', '|닭', '달|기']);
  });
});

test.describe('Enter 전달 확인 (시험 도구 자체 검증)', () => {
  // 앱을 거치지 않는 순진한 핸들러에는 조합 중 Enter가 "그대로" 닿아야, 앱이 막은 것이 의미를 가져요.
  for (const mode of ENTER_MODES) {
    test(`조합 중 Enter(${mode})가 입력창까지 닿고, 이벤트 모양이 의도와 같아요`, async ({ page }) => {
      await page.setContent('<input id="i" aria-label="시험"><script>window.log=[];i.addEventListener("keydown",e=>{if(e.key==="Enter")log.push({c:e.isComposing,k:e.keyCode,v:i.value})});</script>');
      const ime = await newIme(page);
      await ime.type(page.getByLabel('시험'), '교토', { enterWhileComposing: mode });
      await expect(page.getByLabel('시험')).toHaveValue('교토');
      const log = await page.evaluate(() => (window as unknown as { log: { c: boolean; k: number; v: string }[] }).log);
      expect(log).toHaveLength(1);
      if (mode === 'chrome') expect(log[0]).toMatchObject({ c: true, k: 229, v: '교토' });
      if (mode === 'isComposing') expect(log[0]).toMatchObject({ c: true, k: 13, v: '교토' });
      if (mode === 'safari') expect(log[0]).toMatchObject({ c: false, k: 229, v: '교토' });
    });
  }
});

// ───────────── 공통 도우미 ─────────────

interface TripLite {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  companions: string[];
  destinations: { city: string }[];
  places: { name: string }[];
  visits: { title: string; memo?: string }[];
  notes: { date: string; text: string }[];
}
interface Snapshot {
  trips: TripLite[];
  profileName: string;
}

async function snapshot(page: Page): Promise<Snapshot> {
  return page.evaluate(() => {
    const api = (window as unknown as { __ttotteona: { store: { getState: () => { trips: TripLite[]; preferences: { name?: string } } } } }).__ttotteona;
    const state = api.store.getState();
    return {
      profileName: state.preferences.name ?? '',
      trips: state.trips.map((t) => ({
        id: t.id,
        name: t.name,
        startDate: t.startDate,
        endDate: t.endDate,
        companions: [...t.companions],
        destinations: t.destinations.map((d) => ({ city: d.city })),
        places: t.places.map((p) => ({ name: p.name })),
        visits: t.visits.map((v) => ({ title: v.title, memo: v.memo })),
        notes: t.notes.map((n) => ({ date: n.date, text: n.text })),
      })),
    };
  });
}

async function tripOf(page: Page, id: string): Promise<TripLite> {
  const found = (await snapshot(page)).trips.find((t) => t.id === id);
  if (!found) throw new Error(`여행 ${id}을(를) 찾지 못했어요`);
  return found;
}

async function settle(page: Page): Promise<void> {
  // 낙관적 저장이 끝나고 화면이 한 번 다시 그려질 때까지
  await flushStore(page);
  await nextFrames(page);
}

const WORD = '교토 단풍 여행';

// ───────────── /trips/new ─────────────

test.describe('여행 만들기 (/trips/new)', () => {
  for (const mode of ENTER_MODES) {
    test(`여행 이름 — 조합 중 Enter(${mode})는 제출하지 않고, 값이 정확해요`, async ({ page }) => {
      await openWith(page, 0, '/trips/new');
      const ime = await newIme(page);
      const name = page.getByLabel('여행 이름');
      await ime.type(name, WORD, { enterWhileComposing: mode });
      await expect(name).toHaveValue(WORD);
      await settle(page);
      await expect(page).toHaveURL(/\/trips\/new/);
      expect((await snapshot(page)).trips).toHaveLength(0);
      // 조합이 끝난 Enter도 이 화면에서는 제출하지 않아요 (제출은 버튼으로)
      await ime.enter();
      await settle(page);
      await expect(name).toHaveValue(WORD);
      await expect(page).toHaveURL(/\/trips\/new/);
      expect((await snapshot(page)).trips).toHaveLength(0);

      // 도시를 넣고 버튼으로 한 번만 만들어져요
      await ime.type(page.getByRole('combobox', { name: '나라·도시' }), '교토', { enterWhileComposing: mode });
      await ime.enter();
      await expect(page.getByRole('list', { name: '고른 여행지' }).getByRole('listitem')).toHaveCount(1);
      // 날짜는 미리 정해져 있지 않아요: 같은 날을 두 번 눌러 당일 여행으로
      const day = page.locator('button[data-date]').nth(20);
      await day.click();
      await day.click();
      await page.getByRole('button', { name: '여행 만들기' }).dblclick();
      await expect(page).toHaveURL(/\/plan\?trip=/);
      const trips = (await snapshot(page)).trips;
      expect(trips).toHaveLength(1);
      expect(trips[0]?.name).toBe(WORD);
      expect(trips[0]?.destinations.map((d) => d.city)).toEqual(['교토']);
    });
  }

  for (const mode of ENTER_MODES) {
    test(`나라·도시 — 조합 중 Enter(${mode})는 칩을 만들지 않고, 확정 뒤 Enter는 정확히 한 번 만들어요`, async ({ page }) => {
      await openWith(page, 0, '/trips/new');
      const ime = await newIme(page);
      const input = page.getByRole('combobox', { name: '나라·도시' });
      const chips = page.getByRole('list', { name: '고른 여행지' }).getByRole('listitem');

      await ime.type(input, '교토', { enterWhileComposing: mode });
      await settle(page);
      await expect(input).toHaveValue('교토');
      await expect(chips).toHaveCount(0);

      await ime.enter();
      await expect(chips).toHaveCount(1);
      await expect(chips.first()).toContainText('교토');
      await expect(input).toHaveValue('');

      // 빈 입력의 Enter는 아무것도 만들지 않아요
      await ime.enter();
      await settle(page);
      await expect(chips).toHaveCount(1);

      // 사전에 없는 곳은 쓴 그대로 (마지막 음절 받침이 조합 중일 때)
      await ime.type(input, '단풍길', { enterWhileComposing: mode });
      await expect(input).toHaveValue('단풍길');
      await expect(chips).toHaveCount(1);
      await ime.enter();
      await expect(chips).toHaveCount(2);
      await expect(chips.nth(1)).toContainText('단풍길');
      await expect(chips.nth(1)).not.toContainText('단풍기');
      await expect(page).toHaveURL(/\/trips\/new/);
    });
  }

  test('나라·도시 — 조합 상태가 바뀔 때마다 Enter 키다운(229)이 와도 아무것도 만들지 않아요', async ({ page }) => {
    await openWith(page, 0, '/trips/new');
    const ime = await newIme(page);
    const input = page.getByRole('combobox', { name: '나라·도시' });
    const chips = page.getByRole('list', { name: '고른 여행지' }).getByRole('listitem');
    await ime.type(input, '오사카', { enterEveryStep: true });
    await settle(page);
    await expect(input).toHaveValue('오사카');
    await expect(chips).toHaveCount(0);
    await ime.enter();
    await expect(chips).toHaveCount(1);
    await expect(chips.first()).toContainText('오사카');
  });

  test('나라·도시 — 쉼표로 이어 쓰면 앞의 도시가 한 번씩만 들어가요 (교토,오사카)', async ({ page }) => {
    await openWith(page, 0, '/trips/new');
    const ime = await newIme(page);
    const input = page.getByRole('combobox', { name: '나라·도시' });
    const chips = page.getByRole('list', { name: '고른 여행지' }).getByRole('listitem');
    await ime.type(input, '교토,오사카', { enterWhileComposing: 'chrome' });
    await settle(page);
    await expect(chips).toHaveCount(1);
    await expect(input).toHaveValue('오사카');
    await ime.enter();
    await expect(chips).toHaveCount(2);
    await expect(chips.nth(0)).toContainText('교토');
    await expect(chips.nth(1)).toContainText('오사카');
    await expect(input).toHaveValue('');
  });

  test('나라·도시 — 목록에서 고른 항목이 Enter로 한 번만 들어가요', async ({ page }) => {
    await openWith(page, 0, '/trips/new');
    const ime = await newIme(page);
    const input = page.getByRole('combobox', { name: '나라·도시' });
    const chips = page.getByRole('list', { name: '고른 여행지' }).getByRole('listitem');
    await ime.type(input, '오사');
    await expect(page.getByRole('listbox', { name: '도시 추천' })).toBeVisible();
    await page.keyboard.press('ArrowDown');
    await ime.enter();
    await expect(chips).toHaveCount(1);
    await expect(chips.first()).toContainText('오사카');
    await expect(input).toHaveValue('');
  });

  test('나라·도시 — 조합 중에 Tab으로 나가면 완성된 글자로 한 번만 들어가요', async ({ page }) => {
    await openWith(page, 0, '/trips/new');
    const ime = await newIme(page);
    const input = page.getByRole('combobox', { name: '나라·도시' });
    const chips = page.getByRole('list', { name: '고른 여행지' }).getByRole('listitem');
    await ime.type(input, '교토', { leaveComposing: true });
    await page.keyboard.press('Tab');
    await settle(page);
    await expect(chips).toHaveCount(1);
    await expect(chips.first()).toContainText('교토');
    await expect(input).toHaveValue('');
  });

  for (const mode of ENTER_MODES) {
    test(`함께 가는 사람 — 조합 중 Enter(${mode})는 추가하지 않고, 확정 뒤 Enter는 한 번만 추가해요`, async ({ page }) => {
      await openWith(page, 0, '/trips/new');
      const ime = await newIme(page);
      await page.getByText('스타일·세부 설정').click();
      const input = page.getByRole('textbox', { name: '함께 가는 사람' });
      const chips = page.getByRole('list', { name: '함께 가는 사람 목록' }).getByRole('listitem');

      await ime.type(input, '김지우', { enterWhileComposing: mode });
      await settle(page);
      await expect(input).toHaveValue('김지우');
      await expect(chips).toHaveCount(0);

      await ime.enter();
      await expect(chips).toHaveCount(1);
      await expect(chips.first()).toContainText('김지우');
      await expect(input).toHaveValue('');

      await ime.enter();
      await settle(page);
      await expect(chips).toHaveCount(1);

      // 같은 이름을 다시 넣어도 늘지 않고, 다른 이름은 늘어요
      await ime.type(input, '김지우', { enterWhileComposing: mode });
      await ime.enter();
      await settle(page);
      await expect(chips).toHaveCount(1);
      await ime.type(input, '박민서', { enterWhileComposing: mode });
      await ime.enter();
      await expect(chips).toHaveCount(2);
      await expect(chips.nth(1)).toContainText('박민서');
      await expect(page).toHaveURL(/\/trips\/new/);
    });
  }

  test('함께 가는 사람 — 조합 중에 Tab으로 나가면 한 번만 추가해요', async ({ page }) => {
    await openWith(page, 0, '/trips/new');
    const ime = await newIme(page);
    await page.getByText('스타일·세부 설정').click();
    const input = page.getByRole('textbox', { name: '함께 가는 사람' });
    const chips = page.getByRole('list', { name: '함께 가는 사람 목록' }).getByRole('listitem');
    await ime.type(input, '이서연', { leaveComposing: true });
    await page.keyboard.press('Tab');
    await settle(page);
    await expect(chips).toHaveCount(1);
    await expect(chips.first()).toContainText('이서연');
    await expect(input).toHaveValue('');
  });

  test('숙소 이름 — 조합 중 Enter는 제출·중복 없이 값만 남겨요', async ({ page }) => {
    await openWith(page, 0, '/trips/new');
    const ime = await newIme(page);
    await page.getByText('스타일·세부 설정').click();
    const input = page.getByLabel('숙소 이름');
    await ime.type(input, '기온 료칸', { enterWhileComposing: 'chrome' });
    await expect(input).toHaveValue('기온 료칸');
    await expect(page).toHaveURL(/\/trips\/new/);
    expect((await snapshot(page)).trips).toHaveLength(0);
  });
});

// ───────────── /plan ─────────────

test.describe('여행 계획 (/plan)', () => {
  test('장소 검색 — 조합 중 Enter는 아무것도 담지 않고, 결과가 완성된 글자로 걸러져요', async ({ page }) => {
    await openWith(page, 4, '/plan?trip=demo-kyoto');
    const before = (await tripOf(page, 'demo-kyoto')).places.length;
    const ime = await newIme(page);
    await page.getByRole('tab', { name: /^일정 만들기/ }).click();
    const search = page.getByRole('searchbox', { name: '장소 검색' });
    await ime.type(search, '아라시야마', { enterWhileComposing: 'chrome' });
    await expect(search).toHaveValue('아라시야마');
    await ime.enter();
    await expect(search).toHaveValue('아라시야마');
    // 샘플 정보는 기본으로 접혀 있어요
    await page.getByRole('button', { name: /^샘플 정보/ }).click();
    const results = page.getByRole('list', { name: '검색 결과' }).getByRole('listitem');
    await expect(results).toHaveCount(1);
    await expect(results.first()).toContainText('아라시야마 대나무숲');
    await settle(page);
    await expect(results).toHaveCount(1);
    expect((await tripOf(page, 'demo-kyoto')).places).toHaveLength(before);
    await expect(page).toHaveURL(/\/plan/);
  });

  for (const mode of ENTER_MODES) {
    // 장소 이름의 Enter는 "지도에서 찾기"예요(담기는 버튼). 조합 중 Enter는 찾지 않고, 확정 뒤 Enter는 확정된 이름으로 한 번 찾아요.
    test(`직접 입력 장소 이름 — 조합 중 Enter(${mode})는 찾지 않고, 확정 뒤 Enter는 확정된 이름으로 한 번 찾아요`, async ({ page }) => {
      await openWith(page, 4, '/plan?trip=demo-paris');
      const before = (await tripOf(page, 'demo-paris')).places.length;
      const queries: string[] = [];
      await page.route('https://nominatim.openstreetmap.org/**', async (route) => {
        queries.push(new URL(route.request().url()).searchParams.get('q') ?? '');
        await route.fulfill({ json: [] });
      });
      const ime = await newIme(page);
      await page.getByRole('tab', { name: /^일정 만들기/ }).click();
      // 검색창 → "지도에서 찾기"로 지도 검색 칸을 열고(열리자마자 한 번 찾아요), 장소 이름 칸을 비운 뒤 한글을 조합해요
      await page.getByRole('searchbox', { name: '장소 검색' }).fill('빵집');
      await page.getByRole('button', { name: '‘빵집’ 지도에서 찾기' }).click();
      const form = page.getByRole('form', { name: '지도 검색' });
      const name = form.getByLabel('장소 이름');
      await expect(name).toBeFocused();
      await expect.poll(() => queries).toEqual(['빵집']);
      queries.length = 0;
      await name.fill('');

      await ime.typeFocused('에펠탑 근처 빵집', { enterWhileComposing: mode });
      await settle(page);
      await expect(name).toHaveValue('에펠탑 근처 빵집');
      await expect(form).toBeVisible();
      await expect(form.getByRole('alert')).toHaveCount(0);
      expect((await tripOf(page, 'demo-paris')).places).toHaveLength(before);
      expect(queries).toEqual([]);

      await ime.enter();
      await expect(form.getByText(/지도에서 찾지 못했어요/)).toBeVisible();
      expect(queries).toEqual(['에펠탑 근처 빵집']);
      expect((await tripOf(page, 'demo-paris')).places).toHaveLength(before);
      await form.getByRole('button', { name: '일정 추가', exact: true }).click();
      await expect(form).toBeHidden();
      await settle(page);
      const after = await tripOf(page, 'demo-paris');
      expect(after.places).toHaveLength(before + 1);
      expect(after.places.filter((place) => place.name === '에펠탑 근처 빵집')).toHaveLength(1);
      expect(after.places.map((place) => place.name)).not.toContain('에펠탑 근처 빵');
    });
  }

  test('직접 입력 장소 이름 — 확정 뒤 Enter를 연달아 눌러도 담기지 않고, 담기 버튼으로 한 번만 담아요', async ({ page }) => {
    await openWith(page, 4, '/plan?trip=demo-paris');
    const before = (await tripOf(page, 'demo-paris')).places.length;
    await page.route('https://nominatim.openstreetmap.org/**', (route) => route.fulfill({ json: [] }));
    const ime = await newIme(page);
    await page.getByRole('tab', { name: /^일정 만들기/ }).click();
    await page.getByRole('searchbox', { name: '장소 검색' }).fill('공원');
    await page.getByRole('button', { name: '‘공원’ 지도에서 찾기' }).click();
    const form = page.getByRole('form', { name: '지도 검색' });
    await form.getByLabel('장소 이름').fill('');
    await ime.typeFocused('몽수리 공원');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await settle(page);
    expect((await tripOf(page, 'demo-paris')).places).toHaveLength(before);
    await form.getByRole('button', { name: '일정 추가', exact: true }).click();
    await settle(page);
    const after = await tripOf(page, 'demo-paris');
    expect(after.places.filter((place) => place.name === '몽수리 공원')).toHaveLength(1);
    expect(after.places).toHaveLength(before + 1);
  });
});

// ───────────── /diary ─────────────

/** 노트가 없는 마지막 날의 다이어리 */
async function openDiary(page: Page): Promise<TripLite> {
  await openWith(page, 4, '/');
  const kyoto = await tripOf(page, 'demo-kyoto');
  await page.goto(`/diary?trip=demo-kyoto&date=${kyoto.endDate}&debug=1`);
  await expect(page.getByRole('button', { name: '방문 기록', exact: true }).first()).toBeVisible();
  return kyoto;
}


test.describe('다이어리 (/diary)', () => {
  for (const mode of ENTER_MODES) {
    test(`방문 기록 제목·메모 — 조합 중 Enter(${mode})는 저장하지 않고, 확정 뒤 Enter는 한 번만 저장해요`, async ({ page }) => {
      const kyoto = await openDiary(page);
      const ime = await newIme(page);
      await page.getByRole('button', { name: '방문 기록', exact: true }).first().click();
      const dialog = page.getByRole('dialog');
      const title = dialog.getByLabel('다녀온 곳·기록 제목');
      const memo = dialog.getByLabel('남기고 싶은 메모');
      await expect(title).toBeFocused();

      // 메모 먼저: 조합 중 Enter는 줄바꿈도 만들지 않아요
      await ime.type(memo, '단풍이 정말 예뻤어요', { enterWhileComposing: mode });
      await expect(memo).toHaveValue('단풍이 정말 예뻤어요');

      await ime.type(title, '청수사 단풍길', { enterWhileComposing: mode });
      await settle(page);
      await expect(title).toHaveValue('청수사 단풍길');
      await expect(dialog).toBeVisible();
      expect((await tripOf(page, 'demo-kyoto')).visits).toHaveLength(kyoto.visits.length);

      await ime.enter();
      await expect(dialog).toBeHidden();
      await settle(page);
      const after = await tripOf(page, 'demo-kyoto');
      expect(after.visits).toHaveLength(kyoto.visits.length + 1);
      const saved = after.visits.filter((visit) => visit.title === '청수사 단풍길');
      expect(saved).toHaveLength(1);
      expect(saved[0]?.memo).toBe('단풍이 정말 예뻤어요');
    });
  }

  test('방문 기록 제목 — 확정 뒤 Enter를 연달아 눌러도 한 번만 저장해요', async ({ page }) => {
    const kyoto = await openDiary(page);
    const ime = await newIme(page);
    await page.getByRole('button', { name: '방문 기록', exact: true }).first().click();
    await ime.typeFocused('니조성');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await settle(page);
    const after = await tripOf(page, 'demo-kyoto');
    expect(after.visits.filter((visit) => visit.title === '니조성')).toHaveLength(1);
    expect(after.visits).toHaveLength(kyoto.visits.length + 1);
  });

  for (const mode of ENTER_MODES) {
    test(`하루 감상 노트 — 조합 중 Enter(${mode})는 줄바꿈·중복 없이, 확정 뒤 Enter는 줄바꿈 하나만 넣어요`, async ({ page }) => {
      const kyoto = await openDiary(page);
      const ime = await newIme(page);
      const note = page.getByRole('textbox', { name: /의 감상$/ });
      await ime.type(note, '오늘은 단풍이 정말 예뻤어요', { enterWhileComposing: mode });
      await expect(note).toHaveValue('오늘은 단풍이 정말 예뻤어요');

      await ime.enter();
      await expect(note).toHaveValue('오늘은 단풍이 정말 예뻤어요\n');
      await ime.typeFocused('내일도 걸어요', { enterWhileComposing: mode });
      await expect(note).toHaveValue('오늘은 단풍이 정말 예뻤어요\n내일도 걸어요');

      // 감상 노트의 저장 표시 (상단 바의 "이 기기에 저장됨"과 구분해 본문에서 찾아요)
      await expect(page.getByRole('main').getByText('저장됨', { exact: true })).toBeVisible();
      await settle(page);
      const saved = (await tripOf(page, 'demo-kyoto')).notes.filter((item) => item.date === kyoto.endDate);
      expect(saved).toHaveLength(1);
      expect(saved[0]?.text).toBe('오늘은 단풍이 정말 예뻤어요\n내일도 걸어요');
    });
  }
});

// ───────────── 검색 상자 (/trips, /explore) ─────────────

test.describe('검색 상자', () => {
  test('내 여행 검색 (/trips) — 조합 중 Enter는 아무것도 바꾸지 않고, 완성된 글자로 걸러요', async ({ page }) => {
    await openWith(page, 4, '/trips');
    const ime = await newIme(page);
    const search = page.getByRole('searchbox', { name: '내 여행 검색' });
    const cards = page.locator('article');
    const total = await cards.count();
    expect(total).toBeGreaterThan(1);

    // 내 여행에는 예정·여행 중 여행만 있어요(지난 여행은 다이어리) → 예정인 남프랑스(니스)로 찾아요
    await ime.type(search, '니스', { enterWhileComposing: 'chrome' });
    await expect(search).toHaveValue('니스');
    await expect(cards).toHaveCount(1);
    await expect(cards.first()).toContainText('남프랑스 바다');
    await ime.enter();
    await settle(page);
    await expect(search).toHaveValue('니스');
    await expect(cards).toHaveCount(1);
    await expect(page).toHaveURL(/\/trips(\?|$)/);

    // 조합 중 중간 상태(받침이 아직 붙기 전)에도 목록이 깨지지 않고, 지우면 전부 돌아와요
    await page.getByRole('button', { name: '내 여행 검색 지우기' }).click();
    await expect(cards).toHaveCount(total);
    await ime.type(search, '파리', { enterEveryStep: true });
    await expect(search).toHaveValue('파리');
    await expect(cards).toHaveCount(1);
    await expect(cards.first()).toContainText('파리 가을 산책');
  });

  test('여행지 검색 (/explore) — 조합 중 Enter는 아무것도 바꾸지 않아요', async ({ page }) => {
    await openWith(page, 4, '/explore');
    const ime = await newIme(page);
    const search = page.getByRole('searchbox', { name: '여행지 검색' });
    await ime.type(search, '교토', { enterWhileComposing: 'chrome' });
    await expect(search).toHaveValue('교토');
    const articles = page.locator('article');
    const count = await articles.count();
    await ime.enter();
    await settle(page);
    await expect(search).toHaveValue('교토');
    await expect(articles).toHaveCount(count);
    await expect(page).toHaveURL(/\/explore/);
  });

  test('공유 일정 검색 (/explore?tab=shared) — 조합 중 Enter는 아무것도 바꾸지 않아요', async ({ page }) => {
    await openWith(page, 4, '/explore?tab=shared');
    const ime = await newIme(page);
    const search = page.getByRole('searchbox', { name: '도시나 일정 제목 검색' });
    await ime.type(search, '교토', { enterWhileComposing: 'chrome' });
    await expect(search).toHaveValue('교토');
    const articles = page.locator('article');
    const count = await articles.count();
    await ime.enter();
    await settle(page);
    await expect(search).toHaveValue('교토');
    await expect(articles).toHaveCount(count);
    await expect(page).toHaveURL(/\/explore/);
  });
});

// ───────────── /settings, /auth ─────────────

test.describe('설정과 로그인', () => {
  // 프로필 이름 칸이 바로 보이는 옛 디자인으로 재요
  test.use({ parts: { 'profile.body': 'classic' } });
  for (const mode of ENTER_MODES) {
    test(`프로필 이름 — 조합 중 Enter(${mode})는 저장하지 않고, 저장은 완성된 이름으로 한 번만 해요`, async ({ page }) => {
      await openWith(page, 4, '/settings?tab=profile');
      // 저장 호출을 기록해서 "반쯤 조합된 글자"가 저장되지 않는지 봐요
      await page.evaluate(() => {
        const w = window as unknown as {
          __imeSaved?: string[];
          __ttotteona: { store: { updatePreferences: (fn: (p: { name?: string }) => unknown) => unknown; getState: () => { preferences: { name?: string } } } };
        };
        const store = w.__ttotteona.store;
        const original = store.updatePreferences.bind(store);
        w.__imeSaved = [];
        store.updatePreferences = (fn) => {
          w.__imeSaved?.push((fn(store.getState().preferences) as { name?: string }).name ?? '');
          return original(fn);
        };
      });
      const ime = await newIme(page);
      const name = page.getByPlaceholder('여행자');
      await ime.type(name, '김지우', { enterWhileComposing: mode });
      await expect(name).toHaveValue('김지우');
      await ime.enter();
      await expect(name).toHaveValue('김지우');
      await expect.poll(async () => (await snapshot(page)).profileName, { message: '자동 저장(600ms 뒤)이 돌아 완성된 이름이 저장돼요' }).toBe('김지우');
      await flushStore(page);
      const saved = await page.evaluate(() => (window as unknown as { __imeSaved: string[] }).__imeSaved);
      expect(saved, '저장 호출은 완성된 이름으로 한 번만').toEqual(['김지우']);
    });
  }

  // 로그인 이메일 칸(/auth) IME 점검은 뺐어요(2026-11-30 로그인 개편): 이메일·비밀번호 로그인이 없어져 /auth에 글자 입력 칸이 없어요.
  // 같은 조합 입력 점검은 위의 프로필 이름 칸 사례들이 해요.
});

// ───────────── 알려진 결함 (test.fail) ─────────────

test.describe('조합 중 자동 저장', () => {
  // 프로필 이름 칸이 바로 보이는 옛 디자인으로 재요
  test.use({ parts: { 'profile.body': 'classic' } });
  // 결함(낮음): 입력이 600ms 멈추면 자동 저장이 돌아, 아직 조합 중인 낱자(예: "김ㅈ")가 그대로 저장돼요.
  // 재현: 설정 > 프로필 > 이름 칸에서 "김"을 치고 ㅈ만 누른 채 0.6초 이상 멈춘다. 저장된 이름이 "김ㅈ"이 되고
  // 홈 계정 카드에도 그렇게 보였다가 다음 글자를 치면 바뀐다. 조합이 끝나기 전에는 저장하지 않아야 한다.
  test('프로필 이름 — 조합 중 멈춰도 낱자는 저장하지 않아요', async ({ page }) => {
    await page.clock.install(); // 자동 저장 디바운스(600ms)를 실제로 기다리지 않고 시계를 앞으로 돌려요
    await openWith(page, 4, '/settings?tab=profile');
    const ime = await newIme(page);
    await ime.type(page.getByPlaceholder('여행자'), '김ㅈ', { leaveComposing: true });
    await page.clock.runFor(900);
    expect((await snapshot(page)).profileName).not.toMatch(/[ㄱ-ㅣ]/);
  });

  // 결함(낮음): 하루 감상 노트도 같아요. 600ms 멈추면 조합 중인 낱자가 포함된 글이 저장돼요.
  // 재현: 다이어리 > 감상 노트에 "오늘은 ㄷ"처럼 치다가 ㄷ을 누른 채 0.6초 이상 멈춘다.
  test('감상 노트 — 조합 중 멈춰도 낱자는 저장하지 않아요', async ({ page }) => {
    await page.clock.install(); // 자동 저장 디바운스(600ms)를 실제로 기다리지 않고 시계를 앞으로 돌려요
    const kyoto = await openDiary(page);
    const ime = await newIme(page);
    await ime.type(page.getByRole('textbox', { name: /의 감상$/ }), '오늘은 ㄷ', { leaveComposing: true });
    await page.clock.runFor(900);
    const saved = (await tripOf(page, 'demo-kyoto')).notes.find((item) => item.date === kyoto.endDate);
    expect(saved?.text ?? '').not.toMatch(/[ㄱ-ㅣ]/);
  });
});
