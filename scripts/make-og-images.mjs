/**
 * 링크 미리보기 그림(public/og)을 만들어요: 도시마다 1장(도시 대표 샘플 사진 + 출처)과 기본 1장.
 * 도시 대표 사진(src/platform/citySamples.ts)을 바꾸거나 도시를 더하면 다시 돌려요. 빠지면 tests/unit/platform/sharedPreview.test.ts가 알려 줘요.
 *
 *   npx vite --port 5199   (다른 창에서)
 *   node scripts/make-og-images.mjs http://localhost:5199
 *
 * 출처(저작자·라이선스)는 그림 안에 적어요. 메신저 미리보기에는 따로 적을 자리가 없어요.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const base = process.argv[2] ?? 'http://localhost:5199';
const OUT = 'public/og';
// 샘플 사진 폭이 960px라 더 키우지 않아요. 비율은 1.905:1
const SIZE = { width: 960, height: 504 };
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: SIZE, deviceScaleFactor: 1 });
await page.addInitScript(() => localStorage.setItem('ttotteona:tutorial-done', '1'));
await page.goto(base);
await page.waitForSelector('header svg');
// 로고 색은 CSS에서 와요 → 계산된 색을 그림 안에 적어 둬요
const logo = await page.evaluate(() => {
  const svg = document.querySelector('header a[aria-label="TripDiary 홈"] svg');
  for (const node of svg.querySelectorAll('*')) {
    const style = getComputedStyle(node);
    for (const name of ['fill', 'stroke', 'stroke-width', 'stop-color', 'opacity']) node.style.setProperty(name, style.getPropertyValue(name));
  }
  return svg.outerHTML;
});
const cities = await page.evaluate(async () => {
  const { CITY_SAMPLE_CATALOG, citySamplePhoto } = await import('/src/platform/citySamples.ts');
  return [...new Set(CITY_SAMPLE_CATALOG.map((sample) => sample.city))].flatMap((city) => {
    const photo = citySamplePhoto(city);
    return photo ? [{ city, image: photo.image.replace(/^asset:/, ''), author: photo.credit?.author ?? '', license: photo.credit?.license ?? '' }] : [];
  });
});

// 앱 화면을 지우고 같은 주소에서 그려요(서체·사진을 그대로 써요)
await page.evaluate(() => {
  document.body.replaceChildren();
  document.body.style.cssText = 'margin:0;background:#182838;overflow:hidden';
});

async function shoot(file, build, arg, quality) {
  await page.evaluate(build, arg);
  await page.evaluate(async () => {
    await Promise.all([...document.images].map((image) => image.decode()));
    await document.fonts.ready;
  });
  await page.screenshot({ path: `${OUT}/${file}`, type: 'jpeg', quality });
}

for (const item of cities) {
  await shoot(
    item.image.split('/').at(-1),
    ({ image, author, license }) => {
      const img = Object.assign(new Image(), { src: image });
      img.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;object-fit:cover';
      const credit = document.createElement('p');
      // 저작자 이름이 아주 긴 것은 앞부분만(전체는 앱 도움말의 "샘플 사진 출처"에 있어요)
      credit.textContent = ['샘플 사진', author.length > 48 ? `${author.slice(0, 47)}…` : author, license].filter(Boolean).join(' · ');
      credit.style.cssText = 'position:fixed;right:20px;bottom:24px;margin:0;padding:5px 12px;border-radius:99px;background:rgb(12 22 30/.72);color:#fff;font:500 17px/1.4 "Pretendard Variable",sans-serif;max-width:900px;white-space:nowrap';
      document.body.replaceChildren(img, credit);
    },
    item,
    74,
  );
}

await shoot(
  'default.jpg',
  (svg) => {
    const img = Object.assign(new Image(), { src: '/bg/sea-1280.webp' });
    img.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;object-fit:cover';
    const card = document.createElement('div');
    card.style.cssText = 'position:fixed;inset:96px 130px;display:grid;place-content:center;justify-items:center;gap:20px;border-radius:36px;background:rgb(244 247 252/.92);color:#182838;font:600 32px/1.4 "Pretendard Variable",sans-serif';
    const mark = new DOMParser().parseFromString(svg, 'text/html').querySelector('svg');
    mark.setAttribute('class', '');
    mark.style.cssText = 'width:440px;height:auto;display:block';
    const line = document.createElement('p');
    line.textContent = '계획은 가볍게, 추억은 오래';
    line.style.margin = '0';
    card.append(mark, line);
    document.body.replaceChildren(img, card);
  },
  logo,
  82,
);
await browser.close();

const map = Object.fromEntries(cities.map(({ city, image }) => [city, image.split('/').at(-1)]).sort(([a], [b]) => a.localeCompare(b, 'ko')));
const lines = Object.entries(map).map(([city, file]) => `  '${city}': '${file}',`);
writeFileSync('api/_lib/ogCities.ts', `/** 도시 → 링크 미리보기 그림(public/og). scripts/make-og-images.mjs가 만들어요. 손으로 고치지 않아요. */\nexport const OG_CITIES: Readonly<Record<string, string>> = {\n${lines.join('\n')}\n};\n`);
console.log(`도시 ${cities.length}장 + 기본 1장`);
