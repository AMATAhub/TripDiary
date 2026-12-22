import type { Page } from '@playwright/test';

/**
 * 글자 대비를 화면에 실제로 그려진 픽셀로 재요.
 * axe는 반투명 유리 + 배경 사진 위의 글자를 "확인 불가"로 넘기는 일이 많아서,
 * 모든 글자를 투명하게 만든 스크린샷에서 글자 상자 안의 가장 밝은·어두운 픽셀을 뽑아
 * 글자색과의 대비가 더 나쁜 쪽을 기준으로 삼아요 (일반 글자 4.5:1, 큰 글자 3:1).
 */
export async function lowContrastText(page: Page): Promise<string[]> {
  const items = await page.evaluate(() => {
    const out: { t: string; cls: string; color: number[]; fs: number; fw: number; x: number; y: number; w: number; h: number; op: number }[] = [];
    const root = document.querySelector('#root');
    if (!root) return out;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = (node.textContent ?? '').trim();
      const el = node.parentElement;
      // 닫힌 <details> 안의 글자는 그려지지 않지만 상자 크기는 남아 있어요(content-visibility) — 재지 않아요
      if (!text || !el || el.closest('[data-debug-root], svg, .sr-only, [aria-hidden="true"] [aria-hidden="true"], details:not([open]) > :not(summary)')) continue;
      const style = getComputedStyle(el);
      const range = document.createRange();
      range.selectNodeContents(node);
      const rect = range.getBoundingClientRect();
      if (style.visibility === 'hidden' || style.display === 'none' || rect.width < 1 || rect.height < 1) continue;
      // 말줄임이나 가로 스크롤 줄에 잘린 글자는 보이는 칸까지만 재요
      let box = { l: rect.left, t: rect.top, r: rect.right, b: rect.bottom };
      for (let anc: Element | null = el; anc && anc !== document.body; anc = anc.parentElement) {
        const cs = getComputedStyle(anc);
        if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
        const ar = anc.getBoundingClientRect();
        // 옆으로 더 있다고 가장자리를 흐린 가로 스크롤 줄: 흐린 곳(36px)의 글자는 밀면 온전히 보이니, 잘린 글자처럼 흐리지 않은 곳까지만 재요
        const faded = cs.maskImage.startsWith('linear-gradient') && anc.scrollWidth > anc.clientWidth + 1;
        const fadeL = faded && anc.scrollLeft > 0 ? 36 : 0;
        const fadeR = faded && anc.scrollLeft + anc.clientWidth < anc.scrollWidth - 1 ? 36 : 0;
        box = { l: Math.max(box.l, ar.left + fadeL), t: Math.max(box.t, ar.top), r: Math.min(box.r, ar.right - fadeR), b: Math.min(box.b, ar.bottom) };
      }
      // 화면 밖으로 걸친 글자는 보이는 부분만 재요 (스크롤하며 잴 때 위·아래에 걸치는 일이 많아요)
      box = { l: Math.max(box.l, 0), t: Math.max(box.t, 0), r: Math.min(box.r, innerWidth), b: Math.min(box.b, innerHeight) };
      if (box.r - box.l < 1 || box.b - box.t < 1) continue;
      if (rect.bottom < 0 || rect.top > innerHeight || rect.right < 0 || rect.left > innerWidth) continue;
      // 아래 메뉴 같은 다른 요소에 가려진 글자는 사용자에게 보이지 않으니 건너뛰어요
      // (가운데와 네 모서리 안쪽을 모두 봐요: 스크롤하며 재면 글자가 아래 메뉴에 반쯤 걸치는 일이 있고, 다음 스크롤에서 온전히 보일 때 다시 재요)
      const cx = (box.l + box.r) / 2;
      const cy = (box.t + box.b) / 2;
      const probes: [number, number][] = [[cx, cy], [box.l + 1, box.t + 1], [box.r - 1, box.t + 1], [box.l + 1, box.b - 1], [box.r - 1, box.b - 1]];
      if (probes.some(([px, py]) => { const hit = document.elementFromPoint(px, py); return !!hit && !el.contains(hit) && !hit.contains(el); })) continue;
      let op = 1;
      for (let e: Element | null = el; e; e = e.parentElement) op *= Number(getComputedStyle(e).opacity);
      if (op === 0) continue;
      const color = (style.color.match(/[\d.]+/g) ?? []).map(Number);
      out.push({ t: text.slice(0, 24), cls: String(el.className).slice(0, 40), color, fs: parseFloat(style.fontSize), fw: parseInt(style.fontWeight, 10), x: box.l, y: box.t, w: box.r - box.l, h: box.b - box.t, op });
    }
    return out;
  });
  const style = await page.addStyleTag({ content: '[data-debug-root]{visibility:hidden!important}*{color:transparent!important;text-shadow:none!important;-webkit-text-fill-color:transparent!important} svg text{fill:transparent!important}' });
  const shot = await page.screenshot();
  await style.evaluate((node) => (node as Element).remove());
  const scale = await page.evaluate(() => window.devicePixelRatio);
  return page.evaluate(
    async ({ b64, list, scale }) => {
      const blob = await (await fetch(`data:image/png;base64,${b64}`)).blob();
      const bitmap = await createImageBitmap(blob);
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const g = canvas.getContext('2d', { willReadFrequently: true });
      if (!g) return [];
      g.drawImage(bitmap, 0, 0);
      const ch = (v: number) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      };
      const lum = (r: number, gg: number, b: number) => 0.2126 * ch(r) + 0.7152 * ch(gg) + 0.0722 * ch(b);
      const bad: string[] = [];
      for (const it of list) {
        const x0 = Math.max(0, Math.floor(it.x * scale));
        const y0 = Math.max(0, Math.floor(it.y * scale));
        const w = Math.min(canvas.width - x0, Math.ceil(it.w * scale));
        const h = Math.min(canvas.height - y0, Math.ceil(it.h * scale));
        if (w < 1 || h < 1) continue;
        const d = g.getImageData(x0, y0, w, h).data;
        let lo = 9;
        let hi = -1;
        for (let i = 0; i < d.length; i += 4) {
          const l = lum(d[i] ?? 0, d[i + 1] ?? 0, d[i + 2] ?? 0);
          lo = Math.min(lo, l);
          hi = Math.max(hi, l);
        }
        const alpha = (it.color[3] ?? 1) * it.op;
        const tl = lum(it.color[0] ?? 0, it.color[1] ?? 0, it.color[2] ?? 0);
        const ratio = (bg: number) => {
          const eff = tl * alpha + bg * (1 - alpha);
          return (Math.max(eff, bg) + 0.05) / (Math.min(eff, bg) + 0.05);
        };
        const worst = Math.min(ratio(lo), ratio(hi));
        const large = it.fs >= 24 || (it.fs >= 18.66 && it.fw >= 700);
        if (worst < (large ? 3 : 4.5)) bad.push(`${worst.toFixed(2)}:1 "${it.t}" .${it.cls}`);
      }
      return bad;
    },
    { b64: shot.toString('base64'), list: items, scale },
  );
}

/**
 * 첫 화면만이 아니라 맨 아래까지 한 화면 높이씩 내려가며 lowContrastText를 다시 재요 (중복 결과는 합쳐요).
 * 창이 아니라 안쪽 칸이 스크롤되는 화면도 가장 큰 스크롤 칸을 찾아 같이 처리해요. 끝나면 맨 위로 돌려놔요.
 */
export async function lowContrastTextScrolled(page: Page): Promise<string[]> {
  const found = new Set<string>();
  // 부드러운 스크롤이 켜져 있으면 재는 도중 화면이 움직여 글자 위치와 스크린샷이 어긋나요
  const noSmooth = await page.addStyleTag({ content: '*{scroll-behavior:auto!important}' });
  const scrollTo = (top: number) =>
    page.evaluate((y) => {
      const root = document.scrollingElement;
      let target: Element | null = root && root.scrollHeight > root.clientHeight + 1 ? root : null;
      if (!target) {
        let best = 0;
        for (const el of Array.from(document.querySelectorAll('*'))) {
          const oy = getComputedStyle(el).overflowY;
          if ((oy === 'auto' || oy === 'scroll') && el.scrollHeight > el.clientHeight + 1 && el.scrollHeight > best) {
            best = el.scrollHeight;
            target = el;
          }
        }
      }
      if (!target) return { max: 0, step: innerHeight };
      target.scrollTop = y;
      return { max: target.scrollHeight - target.clientHeight, step: Math.max(200, Math.floor(target.clientHeight * 0.6)) };
    }, top);
  let top = 0;
  for (let i = 0; i < 40; i += 1) {
    const { max, step } = await scrollTo(top);
    await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
    for (const item of await lowContrastText(page)) found.add(item);
    if (top >= max) break;
    top = Math.min(max, top + step);
  }
  await scrollTo(0);
  await noSmooth.evaluate((node) => (node as Element).remove());
  return [...found];
}
