/**
 * 날짜별 일정: 내가 정한 일정만 보여요(빈 시간 줄 없음). 빈 시간은 "일정 만들기"에서 정해요.
 * 일정 만들기 ① 시간 정하기: 24시간 막대(회색 = 빈 시간) + 시작·완료 시각. 겹치면 "이미 일정이 있는 시간이에요".
 * 여행 요약에는 09–21 같은 고정 하루 대신 현지 시간대와 내 시간과의 시차를 적어요.
 */
import type { Locator, Page } from '@playwright/test';
import { debugReady, expect, test } from './fixtures';
import { openWithTrips, tokyoDay } from './prd-helpers';

async function openPlan(page: Page): Promise<void> {
  await openWithTrips(page, [tokyoDay()], '/');
  await page.goto('/plan?trip=prd-tokyo&debug=1');
  await debugReady(page);
}

const day = (page: Page, label: RegExp) => page.getByRole('region', { name: label });

/** 누르기로 시각 고르기: 단추를 열고 오전·오후 → 시 → 분을 누른 뒤 접어요 */
async function pickTime(scope: Locator, label: string, half: '오전' | '오후', hour: string, minute: string): Promise<void> {
  await scope.getByRole('button', { name: new RegExp(`^${label} `) }).click();
  await scope.getByRole('group', { name: `${label} 오전·오후` }).getByRole('button', { name: half, exact: true }).click();
  await scope.getByRole('group', { name: `${label} 시` }).getByRole('button', { name: hour, exact: true }).click();
  await scope.getByRole('group', { name: `${label} 분` }).getByRole('button', { name: minute, exact: true }).click();
  await scope.getByRole('button', { name: '적용', exact: true }).click();
}

/** 일정 만들기 ① 에서 날짜 고르기 (팝업 없이 바로 넘어가요) */
async function chooseDay(picker: Locator, chip: RegExp): Promise<void> {
  await picker.getByRole('group', { name: '시간표 날짜' }).getByRole('button', { name: chip }).click();
  await expect(picker.getByRole('group', { name: '시간표 날짜' }).getByRole('button', { name: chip })).toHaveAttribute('aria-pressed', 'true');
}

async function openMake(page: Page): Promise<Locator> {
  await page.getByRole('tab', { name: /^일정 만들기/ }).click();
  return page.getByRole('region', { name: /시간 정하기/ });
}

test.describe('날짜별 일정: 내가 정한 일정만', () => {
  test('빈 시간 줄 없이 일정만 보이고, 일정 없는 날은 "일정 만들기"로 안내해요', async ({ page }) => {
    await openPlan(page);
    const busy = day(page, /11월 3일/).getByRole('list', { name: '11월 3일 하루 목록' });
    await expect(busy.getByRole('listitem')).toHaveCount(4);
    await expect(day(page, /11월 3일/).getByText(/비어 있어요/)).toHaveCount(0);
    const empty = day(page, /11월 4일/);
    await expect(empty.getByRole('list', { name: '11월 4일 하루 목록' })).toHaveCount(0);
    await expect(empty).toContainText('아직 정한 일정이 없어요');
    await empty.getByRole('button', { name: '일정 만들기에서 시간 정하기' }).click();
    await expect(page.getByRole('tab', { name: /^일정 만들기/ })).toHaveAttribute('aria-selected', 'true');
  });

  test('날짜 옆 24시간 막대: 일정마다 색 칸이 있고, 마우스를 올리면 무엇이 몇 시부터 몇 시까지인지 보여요', async ({ page }) => {
    await openPlan(page);
    const bar = page.getByRole('group', { name: '11월 3일 24시간 일정 막대' });
    const segments = bar.getByRole('button');
    await expect(segments).toHaveCount(4);
    const first = segments.first();
    await expect(first).toHaveAccessibleName(/^09:00–10:00 · 관광·활동 · 센소지$/);
    await first.hover();
    await expect(page.getByText('09:00–10:00 · 관광·활동 · 센소지', { exact: true })).toBeVisible();
    // 막대는 보기 전용이에요: 눌러도 일정이 바뀌지 않아요
    await first.click();
    await expect(day(page, /11월 3일/).getByRole('list', { name: '11월 3일 하루 목록' }).getByRole('listitem').filter({ hasText: '센소지' })).toContainText('09:00');
  });

  test('여행 요약: 고정 하루(09–21) 대신 현지 시간대와 내 시간과의 시차', async ({ page }, testInfo) => {
    await openPlan(page);
    await expect(page.getByText(/하루 09:00–21:00/)).toHaveCount(0);
    // 데스크톱 프로젝트는 뉴욕 시간, 모바일은 서울 시간으로 돌아요 (도쿄 11월)
    const expected = testInfo.project.name === 'mobile' ? '현지 시간 · Asia/Tokyo · 한국과 시차 없어요' : '현지 시간 · Asia/Tokyo · 미국 동부보다 14시간 빨라요';
    await expect(page.getByText(expected)).toBeVisible();
    // 기기 시계로 지금 현지 시각(오전/오후 h:mm)도 보여 줘요
    await expect(page.getByText(expected)).toContainText(/지금 오[전후] \d{1,2}:\d{2}/);
  });
});

test.describe('숙소: 머무는 날짜를 따로', () => {
  test('맵 검색에서 숙소를 하루만(11.4 → 11.5) 담으면 그 날짜에 들어가고, 일정표에 머무는 줄이 생기고, 숙소 시간에는 다른 일정도 넣을 수 있어요', async ({ page }) => {
    await openPlan(page);
    await page.getByRole('tab', { name: /^일정 만들기/ }).click();
    await page.getByRole('button', { name: '맵 검색' }).click();
    const form = page.getByRole('form', { name: '맵 검색' });
    await form.getByLabel('장소 이름').fill('하루 료칸');
    await form.getByLabel('분류').selectOption('숙소');
    await form.getByLabel('체크인 날짜').selectOption('2026-11-04');
    await form.getByLabel('체크아웃 날짜').selectOption('2026-11-05');
    await expect(form).toContainText('1박');
    await form.getByRole('textbox', { name: '숙소 주소' }).fill('1-2-3 Asakusa, Taito City, Tokyo');
    await form.getByRole('button', { name: '일정 추가', exact: true }).click();

    // 일정 만들기 ①: 11.4는 15:00부터 숙소 줄, 숙소 시간(15:00–15:30 체크인)에 다른 일정을 정해도 겹친다고 막지 않아요
    const picker = page.getByRole('region', { name: /시간 정하기/ });
    await chooseDay(picker, /2일 · 11\.4/);
    await expect(picker.getByRole('group', { name: '11월 4일 머무는 숙소' }).getByRole('button')).toHaveAccessibleName('15:00–24:00 · 숙소 · 하루 료칸 (체크인)');
    await pickTime(picker, '시작 시각', '오후', '3시', '00분');
    await expect(page.getByRole('dialog', { name: '이미 일정이 있는 시간이에요' })).toHaveCount(0);
    await expect(picker.getByRole('status')).toContainText('11월 4일 15:00–16:00을 정했어요');

    // 날짜별 일정: 머무는 날에 숙소 줄이 보여요
    await page.getByRole('tab', { name: /^날짜별 일정/ }).click();
    await expect(day(page, /11월 4일/)).toContainText('15:00–24:00 · 숙소 · 하루 료칸 · 체크인');
    await expect(day(page, /11월 5일/)).toContainText('00:00–11:00 · 숙소 · 하루 료칸 · 체크아웃');
    // 일정 줄 이름에도 체크인·체크아웃이 붙어요
    await expect(day(page, /11월 4일/).getByRole('list', { name: '11월 4일 하루 목록' })).toContainText('하루 료칸 체크인');
    await expect(day(page, /11월 5일/).getByRole('list', { name: '11월 5일 하루 목록' })).toContainText('하루 료칸 체크아웃');

    // 여행 뼈대의 숙소는 접혀 있고(주소·복사는 보여요), 펴면 주소와 날짜를 고쳐요
    const stayToggle = page.getByRole('button', { name: /하루 료칸 체크인 11월 4일 15:00 · 체크아웃 11월 5일 11:00/ });
    await expect(stayToggle).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByText('1-2-3 Asakusa, Taito City, Tokyo')).toBeVisible();
    await stayToggle.click();
    await expect(page.getByRole('textbox', { name: '숙소 주소' })).toHaveValue('1-2-3 Asakusa, Taito City, Tokyo');
    // 담은 장소의 시각 칩에는 "고정" 글자가 없고, 누르면 바로 시각을 바꿔요 (체크인 15:00 → 16:00)
    await page.getByRole('tab', { name: /^일정 만들기/ }).click();
    const card = page.getByRole('list', { name: '담은 장소' }).getByRole('listitem').filter({ hasText: '하루 료칸' });
    await expect(card).not.toContainText('고정');
    // 숙소 시각 칩에는 체크인·체크아웃이 붙어요
    await expect(card.getByRole('button', { name: '11월 5일 11:00 체크아웃 시각 바꾸기' })).toBeVisible();
    await card.getByRole('button', { name: '11월 4일 15:00 체크인 시각 바꾸기' }).click();
    const label = '11월 4일 하루 료칸 시작 시각';
    await card.getByRole('group', { name: `${label} 시` }).getByRole('button', { name: '4시', exact: true }).click();
    await card.getByRole('button', { name: '적용', exact: true }).click();
    await expect(card.getByRole('button', { name: '11월 4일 16:00 체크인 시각 바꾸기' })).toBeVisible();
  });
});

test.describe('일정 만들기 ① 시간 정하기', () => {
  test('겹치는 시간은 "이미 일정이 있는 시간이에요" 팝업, 빈 시간으로 정하면 담는 장소가 정확히 그 시간에 들어가요', async ({ page }) => {
    await openPlan(page);
    const picker = await openMake(page);
    await chooseDay(picker, /1일 · 11\.3/);
    const table = picker.getByRole('list', { name: '11월 3일 시간표' });
    await expect(table.getByRole('listitem')).toHaveCount(4);
    // 24시간 막대: 일정 칸 4개, 나머지는 회색
    await expect(picker.getByRole('group', { name: '11월 3일 24시간 일정 막대' }).getByRole('button')).toHaveCount(4);

    // 09:30 시작 → 센소지(09–10)와 겹쳐요
    await pickTime(picker, '시작 시각', '오전', '9시', '30분');
    const clash = page.getByRole('dialog', { name: '이미 일정이 있는 시간이에요' });
    await expect(clash).toContainText('센소지');
    await expect(picker.getByRole('status')).toContainText('이미 일정이 있는 시간이에요');
    await clash.getByRole('button', { name: '시간 다시 고르기' }).click();
    await expect(clash).toHaveCount(0);

    // 시작을 10:00으로 옮기면 길이(1시간)는 그대로라 완료도 11:00으로 따라와요
    await pickTime(picker, '시작 시각', '오전', '10시', '00분');
    await expect(picker.getByRole('status')).toContainText('11월 3일 10:00–11:00을 정했어요');
    await pickTime(picker, '완료 시각', '오전', '11시', '00분');
    await expect(picker.getByRole('status')).toContainText('11월 3일 10:00–11:00을 정했어요');
    // 정한 시간은 막대에 칠해져요 (10시 = 41.67%)
    await expect(picker.getByTestId('day-bar-pick')).toHaveAttribute('style', /left: 41\.66/);
    // 완료까지 정하면 ② 일정 선택으로 옮겨 검색칸에 커서를 둬요
    await expect(page.getByRole('searchbox', { name: '장소 검색' })).toBeFocused();

    // 샘플 정보는 기본으로 접혀 있어요 → 열어서 담아요
    const sampleToggle = page.getByRole('button', { name: /^샘플 정보/ });
    await expect(sampleToggle).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByRole('list', { name: '검색 결과' })).toHaveCount(0);
    await sampleToggle.click();
    const adder = page.getByRole('button', { name: /가고 싶은 곳에 담기$/ }).first();
    const name = ((await adder.getAttribute('aria-label')) ?? '').replace(/ 가고 싶은 곳에 담기$/, '');
    await adder.click();
    await expect(table.getByRole('listitem').filter({ hasText: name })).toContainText('10:00–11:00');
    await expect(picker.getByRole('status')).toHaveCount(0);
  });

  test('고른 칸 양 끝의 ‹ › 손잡이를 끌거나 화살표 키로 30분씩 옮겨 시각을 바꿔요', async ({ page }) => {
    await openPlan(page);
    const picker = await openMake(page);
    await chooseDay(picker, /2일 · 11\.4/);
    const track = picker.getByRole('group', { name: '11월 4일 24시간 일정 막대' });
    // 모바일은 아래 탭 막대가 덮지 않게 막대를 화면 가운데로 옮겨요
    await track.evaluate((element) => element.scrollIntoView({ block: 'center' }));
    const box = (await track.boundingBox())!;
    const hourPx = box.width / 24;
    // 회색 빈 곳(13시)을 누르면 13:00–14:00, 양 끝에 손잡이가 생겨요
    await page.mouse.click(box.x + hourPx * 13.5, box.y + box.height / 2);
    const start = picker.getByRole('slider', { name: '시작 시각 끌어서 바꾸기' });
    const end = picker.getByRole('slider', { name: '완료 시각 끌어서 바꾸기' });
    await expect(start).toHaveAttribute('aria-valuetext', '13:00');
    await expect(end).toHaveAttribute('aria-valuetext', '14:00');

    // 완료 손잡이를 잡고 오른쪽으로 2시간만큼 끌면 16:00
    const handle = (await end.boundingBox())!;
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
    await page.mouse.down();
    await page.mouse.move(handle.x + handle.width / 2 + hourPx, handle.y + handle.height / 2, { steps: 4 });
    await page.mouse.move(handle.x + handle.width / 2 + hourPx * 2, handle.y + handle.height / 2, { steps: 4 });
    await page.mouse.up();
    await expect(picker.getByRole('status')).toContainText('11월 4일 13:00–16:00을 정했어요');

    // 키보드: 시작 손잡이에서 ← 는 30분, PageDown은 2시간 앞으로 (30분 눈금에 맞춰요)
    await start.focus();
    await page.keyboard.press('ArrowLeft');
    await expect(start).toHaveAttribute('aria-valuetext', '12:30');
    await page.keyboard.press('PageDown');
    await expect(picker.getByRole('status')).toContainText('11월 4일 10:30–16:00을 정했어요');
    // 5분 단위는 시작 시각에서 고쳐요: 10:35 → 손잡이 → 는 11:00으로 눈금에 맞춰요
    await pickTime(picker, '시작 시각', '오전', '10시', '35분');
    await expect(start).toHaveAttribute('aria-valuetext', '10:35');
    await start.focus();
    await page.keyboard.press('ArrowRight');
    await expect(start).toHaveAttribute('aria-valuetext', '11:00');
  });

  test('"다음 날"은 빈 시간이 남아 있어도 팝업 없이 바로 넘어가요', async ({ page }) => {
    await openPlan(page);
    const picker = await openMake(page);
    await chooseDay(picker, /1일 · 11\.3/);
    await picker.getByRole('button', { name: '다음 날' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(picker.getByRole('group', { name: '시간표 날짜' }).getByRole('button', { name: /2일 · 11\.4/ })).toHaveAttribute('aria-pressed', 'true');
  });
  test('일정 선택: 공용 일정(기본 접힘)과 "이 일정 추가하기"는 정한 시간에, 완료가 시작보다 이르면 다음 날까지 이어져요', async ({ page }) => {
    await openPlan(page);
    const picker = await openMake(page);
    await chooseDay(picker, /2일 · 11\.4/);
    const table = picker.getByRole('list', { name: '11월 4일 시간표' });
    const common = page.getByRole('region', { name: '공용 일정' });
    // 공용 일정은 기본으로 접혀 있고, 오른쪽 화살표 머리줄을 눌러 열어요
    const toggle = common.getByRole('button', { name: /공용 일정/ });
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(common.getByRole('button', { name: '저녁 식사' })).toHaveCount(0);
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    // 정한 시간이 없으면 먼저 정하라고 알려요
    await common.getByRole('button', { name: '저녁 식사' }).click();
    await expect(page.getByText('먼저 ① 시간 정하기에서 시작·완료 시각을 정해 주세요.')).toBeVisible();

    await pickTime(picker, '시작 시각', '오후', '6시', '20분');
    await pickTime(picker, '완료 시각', '오후', '8시', '00분');
    await common.getByRole('button', { name: '저녁 식사' }).click();
    await expect(table.getByRole('listitem').filter({ hasText: '저녁 식사' })).toContainText('18:20–20:00');

    // 공용 일정은 검색으로도 찾고, 없는 건 그대로 추가해요
    const search = page.getByRole('searchbox', { name: '장소 검색' });
    await expect(search).toHaveAttribute('placeholder', '일정 추가하기');
    await search.fill('유심');
    await expect(common.getByRole('button', { name: '유심·eSIM 개통' })).toBeVisible();
    // 밤 22:00 → 다음 날 01:30
    await pickTime(picker, '시작 시각', '오후', '10시', '00분');
    await pickTime(picker, '완료 시각', '오전', '1시', '30분');
    await expect(picker).toContainText('다음 날');
    await search.fill('야시장 산책');
    await common.getByRole('button', { name: '‘야시장 산책’ 이 일정 추가하기' }).click();
    await expect(table.getByRole('listitem').filter({ hasText: '야시장 산책' })).toContainText('22:00–24:00');
    // 검색 후 Enter = "이 일정 추가하기" (같은 이름의 공용 일정이 있으면 그걸 넣어요)
    await pickTime(picker, '시작 시각', '오전', '10시', '00분');
    await pickTime(picker, '완료 시각', '오전', '11시', '00분');
    await search.fill('친구 만나기');
    await search.press('Enter');
    await expect(table.getByRole('listitem').filter({ hasText: '친구 만나기' })).toContainText('10:00–11:00');
    await pickTime(picker, '시작 시각', '오후', '12시', '00분');
    await pickTime(picker, '완료 시각', '오후', '1시', '00분');
    await search.fill('점심 식사');
    await search.press('Enter');
    await expect(table.getByRole('listitem').filter({ hasText: '점심 식사' })).toContainText('12:00–13:00');
    await expect(page.getByRole('tab', { name: /일정 만들기 4/ })).toBeVisible();
  });

  test('손잡이를 다른 일정 쪽으로 옮기면 그 일정 경계에서 멈춰요 (겹치지 않게)', async ({ page }) => {
    await openPlan(page);
    const picker = await openMake(page);
    await chooseDay(picker, /1일 · 11\.3/);
    // 11.3: 09–10 · 11–12 일정 사이 10:00–11:00
    await pickTime(picker, '시작 시각', '오전', '10시', '00분');
    await pickTime(picker, '완료 시각', '오전', '11시', '00분');
    const start = picker.getByRole('slider', { name: '시작 시각 끌어서 바꾸기' });
    const end = picker.getByRole('slider', { name: '완료 시각 끌어서 바꾸기' });
    await end.focus();
    await page.keyboard.press('ArrowRight');
    await expect(end).toHaveAttribute('aria-valuetext', '11:00');
    await start.focus();
    await page.keyboard.press('ArrowLeft');
    await expect(start).toHaveAttribute('aria-valuetext', '10:00');
    await expect(page.getByRole('dialog', { name: '이미 일정이 있는 시간이에요' })).toHaveCount(0);
  });
});

test.describe('일정 이름 바꾸기', () => {
  test('날짜별 일정 줄과 일정 만들기 시간표에서 이름 옆 연필로 바로 바꿔요 (Enter 저장 · Esc 취소)', async ({ page }) => {
    await openPlan(page);
    const list = day(page, /11월 3일/).getByRole('list', { name: '11월 3일 하루 목록' });
    // 날짜별 일정: 연필 → 고치고 Enter
    await list.getByRole('button', { name: '센소지 이름 바꾸기' }).click();
    const field = list.getByRole('textbox', { name: '센소지 이름' });
    await expect(field).toBeFocused();
    await field.fill('센소지 아침 산책');
    await field.press('Enter');
    await expect(list.getByRole('button', { name: '센소지 아침 산책', exact: true })).toBeVisible();
    // Esc는 취소
    await list.getByRole('button', { name: '센소지 아침 산책 이름 바꾸기' }).click();
    await list.getByRole('textbox', { name: '센소지 아침 산책 이름' }).fill('다른 이름');
    await page.keyboard.press('Escape');
    await expect(list.getByRole('button', { name: '센소지 아침 산책', exact: true })).toBeVisible();

    // 일정 만들기 시간표: 연필 → 고치고 저장 단추
    const picker = await openMake(page);
    await chooseDay(picker, /1일 · 11\.3/);
    const table = picker.getByRole('list', { name: '11월 3일 시간표' });
    await table.getByRole('button', { name: '센소지 아침 산책 이름 바꾸기' }).click();
    await table.getByRole('textbox', { name: '센소지 아침 산책 이름' }).fill('아사쿠사 산책');
    await table.getByRole('button', { name: '이름 저장' }).click();
    await expect(table.getByRole('listitem').filter({ hasText: '아사쿠사 산책' })).toContainText('09:00–10:00');
  });
});