# TripDiary (구 또떠나)

여행 전에는 가볍게 **계획**하고, 여행 중에는 오늘 일정을 보고, 여행 뒤에는 사진과 감상으로 **다이어리**를 남기고, 다녀온 여정을 **공유 일정**으로 내놓는 한국어 여행 플랫폼이에요. 로그인 없이 내 기기(IndexedDB)에 먼저 저장하는 local-first 앱이고, 클라우드(Supabase)는 설정에서 사용자가 켤 때만 써요. 계획한 일정 위에 실제 방문과 사진이 겹쳐 쌓이는 것이 핵심이에요.

> 배포는 아직 하지 않았어요. 이 문서의 Vercel 절차는 준비 상태 기준이에요.

| 문서 | 내용 |
| --- | --- |
| [PRD.md](PRD.md) | 제품 정의, 아이덴티티, 수용 기준 (구현 기준 문서) |
| [AUDIT.md](AUDIT.md) | 원본 앱 진단 (기능 목록, 문제 목록) |
| [ANALYSIS.md](ANALYSIS.md) | 벤치마킹과 빈틈 분석 |
| NOTES.md | 진행 기록: 결정과 이유, 확인한 것, 아직 확인하지 못한 것 |
| [docs/AGENT_GUIDE.md](docs/AGENT_GUIDE.md) | 구현 규칙, 공용 부품, 스토어 API (코드 쓰기 전 필독) |
| [docs/PLATFORMS.md](docs/PLATFORMS.md) | 웹·앱 동시 개발 규칙: 파일 영역, 옛 앱 호환, 브랜치·배포, 진행 중 작업판 |
| [docs/DATA_MIGRATIONS.md](docs/DATA_MIGRATIONS.md) | 데이터 스키마 버전과 옮기기 규칙 |
| [supabase/README.md](supabase/README.md) | Supabase 설정 상세 |

## 실행 방법

필요한 것: Node.js `>=20 <23` (`package.json`의 `engines`), npm.

```bash
npm install
```

```bash
npm run dev
```

개발 서버는 `http://localhost:5173`이에요 (`vite.config.ts`).

```bash
npm run build
```

```bash
npm run preview
```

`build`는 `tsc -b && vite build`이고 결과는 `dist/`에 나와요. 미리보기 서버는 `http://localhost:4173`이에요. 환경변수는 `.env.example`을 `.env.local`로 복사해 채우고, 비워 두면 로컬 전용으로 동작해요 (`.env`, `.env.local`은 git에서 제외돼요).

### 디버그 패널 (`?debug=1`)

주소 끝에 `?debug=1`을 붙이면 디버그 패널이 열려요 (예: `http://localhost:5173/?debug=1`). 그 탭(세션) 동안 유지되고 `?debug=0`으로 꺼요. 첫 번들에는 들어가지 않고 켰을 때만 불러와요 (`src/debug/DebugPanel.tsx`).

- 상태 보기: 여행·사진·공유 일정 수, 저장소 종류, 영구 저장 여부, 저장 상태, 스키마 버전, 선택한 여행의 JSON
- 데모 데이터: 여행 1·4·50개 넣기, 샘플(교토) 여행 넣기
- 장애 주입: 저장 실패, 용량 초과, 오프라인, 지도 타일 실패, 유리 효과 끄기, 지연 시간
- 가짜 현재 시각: "오늘"을 옮겨서 여행 전/중/후 화면 확인
- 기기 시간대 표시, 테스트 사진 만들기 (EXIF가 든 파일을 내려받아 사진 가져오기 시험)
- `window.__ttotteona`에 `store`, `setFaults`, `setFakeNow`, `demoTrips`, `testPhotos`를 열어 둬요 (E2E와 수동 확인용)

## 테스트 방법

```bash
npm run typecheck
```

```bash
npm run lint
```

```bash
npm test
```

`npm test`는 단위 테스트(Vitest, `tests/unit/**`)를 두 번 돌려요. 전체를 `TZ=Asia/Seoul`로, 날짜 도메인(`tests/unit/domain`)을 `TZ=America/New_York`으로 다시 돌려서 기기 시간대에 기대는 버그를 잡아요. 감시 모드는 `npm run test:watch`예요.

커버리지 (`@vitest/coverage-v8`, 대상은 `src/domain/**`, 줄 80% 기준):

```bash
npx vitest run --coverage
```

E2E (Playwright, `tests/e2e/*.spec.ts`):

```bash
npm run e2e
```

Playwright가 `npm run build` 후 `npm run preview -- --port 4173`을 직접 띄워요(이미 떠 있으면 재사용). 프로젝트는 `desktop`(1280x800, 시간대 America/New_York)과 `mobile`(390x844, Asia/Seoul) 두 개예요. **Chromium이 설치돼 있어야 해요.** 없으면 먼저:

```bash
npx playwright install chromium
```

전체 E2E는 1,000개 남짓이라 십몇 분 걸려요. 고치는 중에는 핵심 묶음(셸·홈·핵심 흐름·저장, 데스크톱)만 돌려도 돼요:

```bash
npm run e2e:quick
```

여러 작업자가 동시에 돌릴 때는 `E2E_PORT`를 다르게 주면 빌드 폴더(`.e2e/<포트>/`)와 서버가 겹치지 않아요:

```bash
E2E_PORT=4201 npx playwright test tests/e2e/home.spec.ts
```

성능(Lighthouse 모바일)은 빌드를 4206 포트로 띄운 뒤 재요. 재는 법과 환경 변수는 `tests/perf/lighthouse.mjs` 맨 위에 있어요:

```bash
npm run perf
```

시안 대조 이미지(`tests/visual/compare-*.png`)는 `node tests/visual/compare.mjs --port <포트>`로 다시 만들어요.

## 구조

```text
src/
  app/        셸(상단 바·하단 메뉴), 라우트(routes.tsx), ErrorBoundary
  domain/     순수 함수와 zod 스키마 (types.ts가 유일한 스키마). React·저장소 의존 없음
  data/       Repository 인터페이스, IndexedDB/메모리 구현, store, 훅, 샘플·시드, supabase/(동기화·인증), migrations/
  platform/   브라우저 어댑터: clock, exif, imageResize, location, mapTiles, notifications, permissions, photoFormat, photos, places
  features/   화면 단위 폴더. auth backup calendar diary explore home plan settings shared stats trip-editor trips
  ui/         공용 부품(Card, Chip, Button …), 디자인 토큰(tokens.css), global.css, 지도 부품
  debug/      ?debug=1 패널, 장애 주입, 가짜 시각, 테스트 사진
tests/
  unit/       Vitest (domain, data, features)
  e2e/        Playwright
  baseline/   원본 화면 캡처 (기능 누락 확인용, 디자인 기준 아님)
supabase/     README.md와 migrations/0001~0003 (SQL)
legacy/       원본 단일 HTML (ttotteona-ux-review.html)
docs/         AGENT_GUIDE, DATA_MIGRATIONS, licenses/, reference/ (요구사항 브리프와 원본 명세)
public/       fonts/, bg/(배경 사진), geo/(세계지도), img/, favicon.svg
```

의존 방향: **UI → 훅(`@/data/hooks`)/store → repository**. 화면은 저장소를 직접 부르지 않고 훅과 `useStore()` 메서드만 써요. `domain/`은 순수해서 어디에도 의존하지 않고, 날짜·일정·충돌·사진 연결·통계·검증 로직은 여기에 두고 `tests/unit/domain/`에서 시험해요. "오늘"은 `Date.now()`가 아니라 `useNow()`/`getNow()`(`@/platform/clock`)로 얻어요. 이 밖의 코드 규칙(새 런타임 의존성 금지, 색 하드코딩 금지 등)은 `docs/AGENT_GUIDE.md`에 있어요.

## 새로 추가하는 법

### 새 기능(화면)

1. `src/features/<기능>/index.tsx`를 만들고 화면을 기본 내보내기(`export default`)로 내놓아요. 그 기능에서만 쓰는 부품과 CSS Module은 같은 폴더에 둬요.
2. `src/app/routes.tsx`에 `const XPage = lazy(() => import('@/features/<기능>'));`와 `<Route path="/<경로>" element={<XPage />} />`를 추가해요 (`*` 라우트보다 위).
3. 데이터는 `@/data/hooks`의 훅과 `useStore()`로만 다뤄요. 빈·로딩·에러 상태를 모두 만들고, 단위 로직은 `src/domain/`에 순수 함수로 빼요.
4. 새 경로는 `vercel.json`의 rewrite가 이미 처리해요 (`assets/ fonts/ geo/ img/ bg/ favicon.svg` 외 전부 `index.html`).
5. 메뉴에 노출하려면 `src/app/Shell.tsx`의 메뉴를 고쳐요.

### 새 필드

1. `src/domain/types.ts`의 해당 zod 스키마에 필드를 넣어요. **`.default()` 또는 `.optional()`을 꼭 달아서** 필드가 없는 예전 기록도 그대로 검증을 통과하게 해요 (`tripSchema`의 `themes`, `archived`가 본보기).
2. 필드만 더하고 모양을 바꾸지 않으면 `SCHEMA_VERSION`(현재 2)은 그대로 둬도 돼요. 기존 필드의 모양이 바뀌거나 변환이 필요하면 `SCHEMA_VERSION`을 올리고, 순수 변환 함수(예: `src/domain/migrate-v2-v3.ts`)를 테스트부터 써서 만들고, IndexedDB 구조가 바뀌면 `src/data/idbRepository.ts`의 `upgrade()`에 `if (oldVersion < N)`를 덧붙여요. 기존 store는 지우지 않아요. 순서는 `docs/DATA_MIGRATIONS.md`의 "v3를 더할 때"를 따라요.
3. 백업 호환: `backupSchema.schemaVersion`의 상한이 `SCHEMA_VERSION`을 따라가요. 더 높은 버전 파일은 거절하고 낮은 버전은 변환해서 받아요. 이전 버전 백업 테스트(`tests/unit/data/backup.test.ts`)는 지우지 말고 회귀 테스트로 남겨요. 백업에 담는 항목은 `src/features/backup/`에서 정리해요 (`sanitize.ts`).
4. Supabase 동기화 대상이면 `supabase/migrations/`에 새 번호의 SQL을 더해요 (기존 파일은 고치지 않아요). 여행은 JSONB 한 덩어리라 보통 SQL 변경이 필요 없어요.
5. 화면에서 값을 바꿀 때는 `updatedAt: getNow().toISOString()`를 같이 갱신해요.

### 새 홈 카드

1. `src/features/home/`에 카드 컴포넌트를 만들어요 (예: `XxxCard.tsx`, `Card`/`CardHead` 사용).
2. `src/features/home/index.tsx`의 `HOME_CARDS` 배열에 한 줄 더해요: `{ id, name, label, Component: XxxCard }`. `label`은 실패했을 때 "…를 불러오지 못했어요"에 쓰여요.
3. `src/domain/homeLayout.ts`의 `HOME_WIDGET_IDS`에 id를 넣고, 데스크톱·모바일 기본 배치(순서·보이기·크기 S/M/L)에 자리를 정해요. 저장된 배치에 없는 새 카드는 끝에 보이게 붙어요.
4. `src/features/home/home.module.css`의 `max-width: 1199px`(2열)와 `767px`(1열) 블록에서 `[data-slot-id='xxx']`의 높이를 정해요. 데스크톱에서는 크기 S/M/L이 칸 너비를 정해요.

## 디자인 토큰

- 위치: `src/ui/tokens.css`. 색·반경·간격·서체·모션 토큰이 모두 여기 있어요. 컴포넌트 CSS에는 값을 직접 쓰지 않고 `var(--…)`만 써요.
- 모드: 기본 `:root`(라이트), `:root[data-theme='dark']`(다크, 같은 토큰 이름을 덮어써요), 그리고 불투명 대체 블록 세 가지(`@supports not (backdrop-filter…)`, `@media (prefers-reduced-transparency: reduce)`, `:root[data-glass='off']`)가 유리 토큰을 `--solid-shell`/`--solid-card`로 바꿔요. 색을 더하면 라이트와 다크 둘 다 정의하고, 유리 토큰이면 불투명 블록에도 넣어요.
- 의미 규칙: **분홍(`--pink`, 글자 `--pink-ink`) = 다녀온 곳·주요 행동·확정**, **연두(`--lime`, `--lime-soft`, 글자 `--lime-ink`) = 계획 중·앞으로·나**. 다른 뜻으로 쓰지 않아요. 디스플레이 서체(`className="display"`)는 도시·나라·여행 이름·사용자 이름 같은 고유명사에만 써요.
- 서체: 외부 웹폰트 없이 `public/fonts/`에 직접 담았어요. `pretendard.css`/`pretendard/*.woff2`(본문, `--font-body`), `gamja-flower.css`/`gamja-flower/*.woff2`·`jua.css`/`jua/*.woff2`(디스플레이, `--font-display`, 설정에서 고른 하나만 받아요). 라이선스는 `docs/licenses/`에 있어요.
- 이름 서체 고르기: `--font-display`는 `<html data-display-font>`에 따라 바뀌어요. 기본(`gamja`)은 `:root` 값이고, `jua`·`body`는 `tokens.css`에서 덮어써요. 고른 서체의 CSS만 불러와요(`src/app/fonts.ts`의 `fontStylesheets`). 새 서체는 `scripts/split-font.py`로 20자씩 나눠서 넣어요.
- 배경 사진: `public/bg/sea-768.webp`, `sea-1280.webp`, `sea-1920.webp`. 화면 폭별 선택은 `src/app/Shell.module.css`에서 해요. 바꿀 때는 세 파일을 같은 이름으로 교체하거나 그 CSS를 함께 고쳐요.

## Supabase 연결하기

자세한 내용은 [supabase/README.md](supabase/README.md)에 있어요. 요약:

1. Supabase 프로젝트를 만들고, `supabase/migrations/0001_init.sql` -> `0002_shared_rpc.sql` -> `0003_storage_account.sql`을 순서대로 적용해요.

```bash
supabase link --project-ref <project-ref>
```

```bash
supabase db push
```

   (CLI 없이 SQL Editor에 순서대로 붙여 넣어도 돼요.)
2. 환경변수 두 개를 `.env.local`(Vercel이면 프로젝트 환경변수)에 넣어요.

```text
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_ANON_KEY=<anon(public) 키>
```

3. Authentication -> URL Configuration에서 Site URL을 배포 주소로 하고, Redirect URLs에 `https://<배포 주소>/auth**`(개발은 `http://localhost:5173/auth**`, 미리보기는 `http://localhost:4173/auth**`)를 등록해요. 앱은 BrowserRouter(해시 아님)와 PKCE를 써서 인증 메일은 요청한 같은 브라우저에서 열어야 해요.
4. **anon 키만** 넣어요. `VITE_` 값은 빌드 결과물에 그대로 들어가요. `service_role` 키가 들어오면 앱이 알아채고 클라우드 기능을 끈 채 콘솔 오류를 남겨요.

두 변수가 없으면 모든 기능이 이 기기에만 저장하는 로컬 전용으로 동작하고 Supabase SDK도 불러오지 않아요. 클라우드 동기화는 설정에서 사용자가 켜고 로그인했을 때만 돌아요.

## Vercel에 올리기

**아직 배포하지 않았어요.** 아래는 배포할 때의 순서예요.

1. Vercel에서 이 Git 저장소를 가져와요(Import Project).
2. 빌드 설정은 `vercel.json`이 정해 줘요: Framework `vite`, Build Command `npm run build`, Output Directory `dist`. 모든 경로를 `index.html`로 돌리는 rewrite(`assets/ fonts/ geo/ img/ bg/ favicon.svg` 제외)와 보안 헤더·캐시 헤더도 같은 파일에 있어요. Node 버전은 `engines`(`>=20 <23`)에 맞춰 Vercel 프로젝트 설정에서 고르세요.
3. 환경변수에 `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`를 넣어요 (비우면 로컬 전용). 타일 제공자를 바꾸면 `VITE_MAP_TILE_URL` 등도 넣어요 (`.env.example` 참고). `VITE_` 값은 빌드 때 들어가니 바꾸면 다시 배포해야 해요.
4. Supabase의 Site URL과 Redirect URLs에 배포 주소의 `/auth**`를 등록해요 (미리보기 배포를 쓰면 그 주소 패턴도).
5. CSP(`vercel.json`의 `Content-Security-Policy`): 지금은 `img-src`에 OpenStreetMap 타일(`tile.openstreetmap.org`, `*.tile.openstreetmap.org`), `connect-src`에 `https://*.supabase.co`와 `wss://*.supabase.co`만 허용해요. 다른 타일 호스트를 쓰면 `img-src`에 그 호스트를 더하고, Supabase를 커스텀 도메인으로 쓰면 `connect-src`에 그 호스트를 더해요.
6. 배포 후 확인:
   - `/stats`, `/trips/<id>/edit`, `/shared/<token>`을 주소창에 직접 열어도 404가 아니에요.
   - 글꼴(Pretendard, Gamja Flower)과 지도(홈의 세계지도, 계획·다이어리의 타일 지도)가 보여요.
   - 개발자 도구 네트워크 탭에 Supabase와 지도 타일 말고 외부 요청이 없어요 (CDN·웹폰트·외부 이미지 없음).
   - 콘솔에 CSP 위반이 없어요.

## 지도·서체·데이터 출처와 라이선스

- 세계지도: [Natural Earth](https://www.naturalearthdata.com/) (퍼블릭 도메인) 데이터를 `world-atlas` 패키지(ISC)의 TopoJSON으로 담았어요. `public/geo/`의 `countries-50m.json`, `countries-110m.json`. 고지는 `docs/licenses/world-atlas.txt`.
- 타일 지도: © OpenStreetMap 기여자 (ODbL), 기본값은 `https://tile.openstreetmap.org/{z}/{x}/{y}.png`. **OSM 공개 타일은 이용 정책상 용량 제한과 SLA가 없고 예고 없이 막힐 수 있어서 실서비스 전에 정책 확인이 필요해요** (`AUDIT.md` 5-4). 제공자를 바꾸려면 `.env.local`에 https 주소(`{z}`, `{x}`, `{y}` 포함)를 넣어요.

```text
VITE_MAP_TILE_URL=https://<타일 서버>/{z}/{x}/{y}.png
VITE_MAP_TILE_ATTRIBUTION=<출처 문구>
VITE_MAP_TILE_ATTRIBUTION_URL=<출처 링크>
```

  타일 설정은 `src/platform/mapTiles.ts` 한 곳에서 읽고, 바꾼 호스트는 `vercel.json` CSP의 `img-src`에도 넣어야 해요.
- 서체: Pretendard (SIL OFL 1.1, `docs/licenses/Pretendard-OFL.txt`), Gamja Flower (SIL OFL 1.1, `docs/licenses/GamjaFlower-OFL.txt`), Jua (SIL OFL 1.1, `docs/licenses/Jua-OFL.txt`).

## 알려진 한계

- 백업은 두 가지예요. 기록 파일(JSON)은 사진 정보만 담고, "사진까지 함께 내려받기"(ZIP)는 사진 원본·썸네일까지 담아요. ZIP 형식과 한도는 `docs/DATA_MIGRATIONS.md` "백업 형식"에 있어요.
- 클라우드 동기화는 여행(trips)만 올려요 (`src/data/supabase/sync.ts`). 사진 파일은 동기화하지 않아요.
- 장소 검색은 샘플 카탈로그(교토)와 직접 입력이에요(실제 장소 API는 소유자 결정으로 보류). 실제 장소 서비스는 `src/platform/places.ts`의 `PlaceProvider`를 구현해 `setPlaceProvider()`로 붙이면 돼요.
- 네이티브 앱은 없고 웹 앱(반응형)만 있어요.
- OSM 공개 타일을 그대로 쓰는 것은 실서비스에 맞지 않아요 (위 "지도" 항목).
