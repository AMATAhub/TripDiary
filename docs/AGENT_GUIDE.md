# 또떠나 — 구현 가이드 (모든 담당 에이전트 필독)

여행 계획 → 여행 중 → 사진 다이어리 → 공유 일정까지 잇는 한국어 여행 플랫폼. 원본(`legacy/ttotteona-ux-review.html`)의 기능을 새 구조로 옮기면서 겉모습은 시안(`docs/reference/dashboard.png`)의 유리 대시보드 언어로 다시 입힌다.

## 읽을 자료
- `docs/reference/PROMPT_FINAL.md` — 전체 요구사항(브리프). 본인 화면과 관련된 부분, "작업 원칙", "기술 조건"은 꼭 읽기.
- `docs/reference/legacy/LEGACY_SPEC.md` — 원본의 화면별 기능·규칙·문구(해요체 톤)·버그 목록. **본인 화면의 기능 인벤토리와 마이크로카피의 기준.** `sample-data.json`, `explore-data.json`도 같은 폴더에 있음.
- `tests/baseline/d_*.png`, `m_*.png` — 원본 화면 캡처(기능 누락 확인용. 디자인 기준 아님).
- `PRD.md`, `AUDIT.md`, `ANALYSIS.md` (루트, 있으면) — 기획서·문제 목록·벤치마킹.
- 구현된 기준 화면: `src/features/home/` (홈 5카드) — 시각 언어와 코드 스타일의 본보기.

## 스택과 규칙
- Vite 8 + React 19 + TypeScript 6 (strict, `noUncheckedIndexedAccess`), react-router 8 (`import … from 'react-router'`), zod 4, idb, lucide-react, CSS Modules. 경로 별칭 `@/` = `src/`.
- **새 런타임 의존성 추가 금지** (허용: react-router, zod, idb, leaflet, exifr, @supabase/supabase-js, lucide-react, d3-geo, topojson-client). 날짜 라이브러리 금지 → `src/domain/date.ts`.
- 금지: `dangerouslySetInnerHTML`, `innerHTML`, 외부 CDN·웹폰트·외부 이미지, base64 이미지 인라인, `Date.now()`/`new Date()`로 "오늘" 계산(→ `useNow()` / `getNow()` + `dateInTimeZone`), 타임스탬프에서 날짜 계산, 11px 미만 글자, 색 하드코딩(토큰만), UI 라이브러리.
- UI는 저장소를 직접 부르지 않는다. `@/data/hooks`의 훅과 `useStore()`의 메서드만 쓴다.
- 도메인 로직(날짜·일정·충돌·사진 연결·통계·검증)은 React 없는 순수 함수로 `src/domain/`에 두고 `tests/unit/domain/`에 Vitest 테스트.
- 문구: 한국어 해요체, 차분하고 안심시키는 톤. 카드 제목·라벨은 짧고 건조하게. 오류는 무엇이 일어났고 무엇이 그대로인지 말한다("저장하지 못했어요. 이전 기록은 그대로예요.").
- 삭제는 확인창 대신 **되돌리기 토스트**(`useToast().undo(...)`). 확인창(`Dialog`)은 되돌릴 수 없는 동작에만.
- 모든 입력창은 `TextField`/`TextAreaField`를 쓰거나, 직접 Enter를 다룰 때 `isImeComposing(event)`이면 무시.
- 버튼 연타로 중복 생성되지 않게(제출 중 잠금 또는 id 기반 멱등).
- 접근성: 시맨틱 HTML, 키보드로 전부 가능, 보이는 포커스, 터치 영역 44px, `aria-label`은 한국어. 색만으로 상태 구분 금지.
- 반응형: 390px 모바일 우선 → 768~1199 → 1280/1440. 가로 스크롤 금지. 모바일 하단 메뉴(높이 ≈ 76px + safe-area)가 내용을 가리지 않게(셸이 이미 padding-bottom을 둠).
- 모든 화면에 빈·로딩·에러 상태. 여행 0개인 빈 여행장에서도 다음 행동이 보여야 한다.

## 디자인 언어 (시안 5규칙)
1. 한눈에 전부: 큰 영문 eyebrow·H1·설명 문단 금지. 화면 머리는 `<PageHeader title sub actions>` 한 줄(22px 굵게).
2. 글보다 사진·지도·칩: 설명 문장 대신 `Cover`, `Chip`, 큰 숫자, 지도.
3. 깊이는 투명도로: 배경 사진 → 셸 → `Card`(반투명) → `Chip`(거의 흰색). 그림자는 셸에만. 카드에 그림자·테두리 넣지 않기.
4. 강조색 의미 고정: **분홍(`--pink`, 글자는 `--pink-ink`) = 다녀온 곳·주요 행동·확정**, **연두(`--lime`, `--lime-soft`, 글자 `--lime-ink`) = 계획 중·앞으로·나**. 다른 뜻으로 쓰지 않기.
5. 디스플레이 서체(`className="display"`)는 고유명사(도시·나라·여행 이름·사용자 이름)에만.

토큰: `src/ui/tokens.css` (색·반경·간격·서체·모션). 반경: 카드 22 / 카드 안 사진·지도 16 / 입력 14 / 칩·버튼 999. 글자: 본문 13, 라벨 11, 화면 제목 22, 큰 숫자 26. 다크 모드는 토큰이 자동으로 바뀌니 토큰만 쓰면 된다.

## 공용 부품 (`import { … } from '@/ui'`)
`Card`(variant `card|strong`, `flush`, `labelledBy`), `CardHead`(icon, title, right, id), `Chip`(variant `light|photo|dashed|pink|lime|warn`, `selected`, `to`, `onClick`, icon), `Button`(variant `primary|ghost|quiet|danger`, size `md|sm`, icon, block), `LinkButton`, `IconButton`/`IconLink`(icon, label 필수, variant `light|photo|bare`, size), `PillTabs`(items, value, onChange, label), `TextField`(label, value, onChange, onEnter, hint, error, hideLabel), `TextAreaField`, `SelectField`, `PageHeader`, `EmptyState`, `Skeleton`, `Note`(tone `info|warn|error`), `Dialog`, `useToast()`(`show`, `undo(message, onUndo)`, `error`), `Cover`(src, seed, variant), `CoverArt`, `RouteMap`, `Icon`, `cx`, `isImeComposing`.
- `@/ui/WorldMap` (`WorldMap` — 벡터 세계지도, `React.lazy`로 불러쓰기. props: `countries: CountryInfo[]`, `scope`, `focusCode`).
- 이미지 참조 문자열: `asset:/img/kyoto-a.webp`(정적 파일) · `photo:<photoId>`(IndexedDB 사진) · `art:<seed>` 또는 없음(자동 생성 풍경 그림). 항상 `<Cover src seed>`로 그린다.
- 보유 사진은 `public/img/kyoto-a.webp`, `kyoto-b.webp`(+`-thumb`), `public/bg/sea-*.webp` 뿐. 그 밖은 `Cover`의 생성 그림을 쓴다. 외부 이미지 금지.
- 공용 부품에 없는 것이 필요하면 **본인 기능 폴더 안에** 만든다. `src/ui/`, `src/app/`, `src/data/`, `src/domain/`의 기존 파일을 고쳐야 하면 고치지 말고 최종 보고에 "필요한 변경"으로 적는다(총괄이 반영). 단, 본인에게 배정된 새 파일은 만들어도 된다.

## 데이터 (`src/domain/types.ts`가 유일한 스키마)
- `Trip` = 여행 하나의 묶음: `destinations[] {city,country,countryCode(ISO 숫자),lat,lng}`, `startDate`/`endDate`(`YYYY-MM-DD`, 여행지 현지), `timezone`(IANA), `cover`, `companionStyle`, `themes[]`, `companions[]`, `budget`, `lodging`, `dayStart`/`dayEnd`, `archived`, `isSample`, `origin`(복사 출처), `places[]`, `schedule[]`, `visits[]`, `notes[]`, `rev`, `createdAt`, `updatedAt`.
- `Place`(담은 장소: category, stayMinutes, priority 1~3, openTime/closeTime + `hoursVerified`, reservedDate/Time, source), `ScheduleItem`(placeId, date, start, end, `fixed`, travelMinutes, `travelSource: estimated|user`), `Visit`(방문 기록), `DayNote`(날짜별 감상), `PhotoMeta`(takenAt 벽시계, offset, lat/lng, date, placeId, visitId, linkSource, hash), `Preferences`, `SharedItinerary`, `Backup`.
- 항목을 만들거나 고칠 때 `updatedAt: getNow().toISOString()`(`@/platform/clock`)을 갱신하고, id는 `newId('pl')` 등으로.
- 샘플 여행(`isSample`)은 통계·지도·공유에서 제외하고 화면에 "샘플 여행" 칩으로 표시한다.

## 상태와 저장 (`@/data/hooks`, `@/data/store`)
훅: `useTrips()`, `useTrip(id)`, `usePhotos(tripId?)`, `usePreferences()`, `useShared()`, `useAppState()`(status `loading|ready|error`, storage, save), `useNow()`(디버그 시각 반영, 1분마다 갱신), `useImageUrl(ref)`, `useStore()`.
store 메서드 (전부 낙관적: 화면 먼저 바뀌고 뒤에서 저장, 실패하면 그 항목만 되돌리고 토스트):
- `putTrip(trip)`, `updateTrip(id, t => ({...t, …}))`, `removeTrip(id)` → undo 함수 반환
- `addPhoto(meta, {full, thumb})`(Promise), `updatePhoto(id, patch)`, `removePhotos(ids)` → undo 함수, `getPhotoBlob(id, 'full'|'thumb')`
- `updatePreferences(p => ({...p, …}))`, `putShared(shared)`, `removeShared(token)` → undo
- `importTrips(trips, photos?, {overwrite?})`, `clearAll()`, `flush()`
도메인 도우미: `@/domain/date`(addDays, diffDays, eachDate, countDays, formatRange, formatMonthDay, formatTimeKo, formatDuration, zonedNow, dateInTimeZone, timeToMinutes, addMinutes …), `@/domain/trip`(tripStatus, tripToday, tripDayNumber, selectHome, scheduleForDate, sortSchedule, placeById, travelStats, countryStatuses, travelDaysByYear, placeCategoryCounts, routePoints, tripTitlePlace), `@/domain/geo`(haversineKm, estimateTravelMinutes), `@/domain/countries`(CITIES, searchCities, resolveDestination), `@/domain/destinations`(DESTINATION_GUIDES, guidesForMonth).

## 라우팅
`src/app/routes.tsx`가 각 기능 폴더의 **`src/features/<기능>/index.tsx` 기본 내보내기**를 lazy로 불러온다. 지금은 자리 표시 화면이 들어 있으니 그 파일을 교체한다. 경로: `/`, `/trips`, `/trips/new`, `/trips/:id/edit`, `/plan?trip=<id>&date=`, `/calendar`, `/diary?trip=<id>&date=`, `/explore?tab=shared`, `/shared/:token`, `/stats`, `/settings?tab=profile|permissions|notifications|security|help`, `/auth`. 여행 선택은 쿼리 `?trip=<id>`(없으면 여행 중 → 다음 여행 → 최근 여행 순으로 고름).

## 작업 방식
- **본인에게 배정된 폴더·파일만** 쓴다. 다른 에이전트가 같은 작업 트리에서 동시에 일한다. `git` 명령(commit/checkout/stash 등)은 쓰지 않는다. `package.json`은 건드리지 않는다.
- 확인: `npx tsc --noEmit`(본인 파일의 오류 0; 남의 파일 오류는 무시하고 보고만), `npx eslint <본인 경로>`, 단위 테스트는 `npx vitest run <본인 테스트 파일>`.
- 화면 확인: 개발 서버가 `http://localhost:5173`에 떠 있다(HMR). Playwright가 깔려 있다(`require('playwright')`, `chromium.launch()` 옵션 없이). `http://localhost:5173/?debug=1`로 열면 `window.__ttotteona.store`에 닿을 수 있고, `await import('/src/data/seed.ts')`의 `demoTrips(today, 4)`를 `store.importTrips()`에 넣어 데모 데이터를 채울 수 있다. 1440×900과 390×844에서 캡처해 직접 보고 고친다(캡처는 스크래치 폴더 `/tmp/claude-0/-home-user-TripDiary/a781c1af-e596-556a-9236-3b0d1b00a4b2/scratchpad/<본인 이름>/`에). 콘솔 에러·경고 0.
- 관련 스킬이 있으면 적극적으로 쓴다(Skill 도구): `frontend-patterns`, `coding-standards`, `tdd-workflow`(도메인 로직), `webapp-testing`(브라우저 확인), `web-security-checklist`(입력·인증·파일), `backend-patterns`(Supabase/SQL).
- 최종 보고(간결하게): 만든·바꾼 파일, 구현한 기능 목록, 원본 대비 빠진 것과 이유, 확인한 것(타입·린트·테스트·캡처)과 **확인하지 못한 것**, 총괄에게 요청하는 공용 코드 변경.

## 동시 작업 규칙 (2회차 추가)
- E2E는 **본인에게 배정된 포트**로 돌린다: `E2E_PORT=<포트> npx playwright test <파일> --trace off`. 빌드는 `.e2e/<포트>/`에 따로 생겨서 다른 작업자와 겹치지 않는다. 포트 없이 `npx playwright test`나 `npm run build`(`dist/`)를 돌리지 않는다.
- 개발 서버 `http://localhost:5173`은 모두가 같이 쓴다. 끄거나 다시 띄우지 않는다.
- 테스트 담당은 `src/`를 고치지 않는다. 앱의 결함을 찾으면 테스트를 `test.fail(...)`로 두고 이유를 주석에 적은 뒤, 최종 보고에 재현 방법과 함께 적는다(수정은 다음 단계에서 담당자가 한다).
- 작업 중 생긴 파일은 커밋하지 않는다(총괄이 커밋한다).

## 빠른 진행 규칙 (2026-11-15, 우선 적용 — 위의 검증 지시보다 앞섬)
- **전체 E2E를 돌리지 않는다.** 확인은 `npx tsc -b --noEmit`, 바꾼 파일의 eslint, 관련 단위 테스트, 그리고 바꾼 화면에 해당하는 spec 파일 + `E2E_PORT=<포트> npm run e2e:quick`(핵심 묶음, 데스크톱, 약 3~5분)까지만. 전체 E2E와 모바일 프로젝트는 총괄이 회차 끝에 한 번 돌린다.
- 캡처는 바꾼 화면만, 데스크톱 1장(필요하면 모바일 1장). Lighthouse는 총괄이 회차 끝에 1회.
- 최종 보고는 짧게: 바꾼 것(파일), 확인한 것(명령과 결과 숫자), 남은 것. 10~20줄.
