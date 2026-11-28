# 로컬 작업 인수인계 (2026-11-28)

로컬 폴더(깃 없음)에서 한 수정·추가를 클라우드(GitHub 저장소 + Claude Code 클라우드 세션)로 넘기는 문서예요.
클라우드 세션은 이 문서와 같은 폴더의 `CLOUD_PROMPT.md`를 따라 작업해요.

## 1. 한눈에

| 항목 | 내용 |
|---|---|
| 기준(원본) | `TripDiary-main (1).zip` — 2026-11-26 20:18에 main에서 받은 zip |
| 바뀐 파일 | 추가 205 (그중 이미지 154) · 수정 100 · 삭제 5 |
| 넘기는 방법 | 깃 패치(`local-changes.patch`, 원본 blob 해시 포함 → `git apply --3way` 가능) + 이미지 zip 2개 |
| 검증 | 패치를 원본에 적용하면 지금 파일 156개(글자 파일 전부)와 바이트까지 같아요(로컬에서 확인) |
| 테스트(로컬 마지막 실행) | e2e 1404 통과 · 실패 0 / 유닛 1172 통과(실패 1은 아래 7번의 `.env.local` 검사, 클라우드에서는 통과) |
| 키·비밀 | 들어 있지 않아요(`.env.local` 제외, 패치에서 키 모양 문자열 검사 0건) |

## 2. `handoff/` 폴더 파일

| 파일 | 내용 |
|---|---|
| `HANDOFF.md` | 이 문서 |
| `CLOUD_PROMPT.md` | 클라우드 세션에 붙여 넣을 프롬프트 |
| `local-changes.patch` | 글자 파일 전부(추가·수정·삭제)의 깃 형식 패치. 각 파일에 `index <원본 blob>..<새 blob>` 줄이 있어요 |
| `images-1.zip`, `images-2.zip` | 새 샘플 장소 사진 154장(`public/img/places/*.jpg`, 총 31.9MB). 패치에는 이미지가 없어서 따로 넣어요 |
| `text-files.zip` | 추가·수정된 글자 파일의 지금 모습(패치가 안 맞을 때 덮어쓰기용 예비) |
| `manifest.json` | 추가·수정·삭제·이미지 파일 목록 |

## 3. 클라우드로 옮기는 법 (사람이 할 일)

1. GitHub 저장소에서 main을 기준으로 새 브랜치를 만들어요. 예: `handoff/local-2026-11-28`
2. 그 브랜치에 **이 `handoff/` 폴더를 통째로** 올려요(웹: Add file → Upload files에 폴더를 끌어다 놓기. 파일당 25MB 한도 안이에요).
   - `.env.local`·`node_modules`·`dist`·`test-results*`는 올리지 않아요.
3. Claude Code 클라우드 세션을 그 저장소로 열고 `CLOUD_PROMPT.md` 내용을 붙여 넣어요.
4. 클라우드 세션이 새 작업 브랜치에 적용·검증한 뒤 PR을 열어요. PR을 확인하고 합쳐요(운영 배포는 main 커밋으로만).
5. Vercel에 환경 변수를 넣어요(아래 6번). 키는 저장소에 올리지 않아요.

## 4. 공용 계약 변경 (docs/PLATFORMS.md §5에 적어 둔 것)

모두 **추가만** 했고 기존 모양은 그대로예요(옛 앱 버전이 깨지지 않게).

- `src/domain/types.ts`
  - `Trip.packing?`(준비물 체크리스트), `Trip.expenses?`(경비), `Trip.expenseRates?`(통화별 환율, 사용자가 적은 값)
  - `Preferences.packingTemplates?`(저장한 준비물 목록, 최대 5개)
  - 새 스키마: `packingItemSchema`, `expenseSchema`, `packingTemplateSchema`, `EXPENSE_CATEGORIES`, `LIMITS`에 준비물 한도
  - 모두 `.optional().catch(undefined)` — 형식이 틀리면 그 칸만 버리고 여행·설정은 살려요. 공유 일정에는 들어가지 않아요.
- `src/data/journal.ts`·`src/data/store.ts` (닫기 직전 변경 지키기)
  - `TabLocks`에 선택 함수 `whenReleased`·`exclusive` 추가, `WriteJournal`에 `otherLiveTabs`·`whenTabClosed`·`exclusiveReplay` 추가.
  - 열려 있는 탭이 다른 탭이 닫히는(잠금이 풀리는) 즉시 그 탭이 저장하지 못한 기록을 합쳐요. 남은 기록 넣기는 탭끼리 한 번에 하나만(`ttotteona:journal-replay` 잠금). 저장 모양은 그대로예요.
- `src/data/seed.ts`: 샘플 여행에 여행 중·다녀온 여행(`sampleOngoingTrip` 다낭, `samplePastTrip` 타이베이) 추가.
- `package.json`·`package-lock.json`: `@types/google.maps`(개발용)만 추가.
- `tsconfig.json`: `types`에 `google.maps`.
- `vercel.json` CSP: 구글 지도(`maps.googleapis.com`, `*.gstatic.com` 등)와 항공편 조회(`aerodatabox.p.rapidapi.com`) 허용. `tests/unit/security/csp.test.ts`가 맞춰 확인해요.
- `.env.example`: `VITE_GOOGLE_MAPS_API_KEY`, `VITE_GOOGLE_MAPS_MAP_ID`, `VITE_FLIGHT_API_KEY`(모두 선택) 설명 추가.

PR이 main에 합쳐지면 §5의 해당 줄(준비물·경비·구글 지도·탭 닫기 복구)을 지우고 §6 변경 기록에 커밋과 함께 옮겨요.

## 5. 기능별 변경

### 여행 계획(`/plan`)
- **탭**: 날짜별 일정 · **일정 만들기**(예전 "가고 싶은 곳") · **여행 경비** — 셋 다 파스텔 포인트.
- **날짜별 일정**: 내가 정한 일정만 보여요(빈 시간 줄 없음). 날짜 옆 24시간 막대(일정마다 다른 색, 마우스·탭으로 내용 보기), 머무는 숙소는 막대 아래 보라 줄 + 목록 위 "숙소 · 체크인/머무는 중/체크아웃" 줄.
  - 일정 줄에서 "시간이 겹쳐요"·"이동시간 확인 필요"·"영업시간 확인 안 됨" 문구를 뺐어요(겹침은 위 "확인할 점"에만). 추정할 수 없는 이동은 여전히 시간을 지어내지 않아요.
  - 숙소 일정 이름에 **체크인/체크아웃**을 붙여요(예: "선사이드 호텔 체크아웃"). 숙소 체크인·체크아웃과 겹치는 일정은 충돌이 아니에요.
  - 일정 이름 옆 ✏️로 **이름 바꾸기**(Enter 저장·Esc 취소). 장소면 장소 이름, 빠른 채우기(식사 등)는 그 일정만 새 이름으로(`renameScheduleItem`).
- **일정 만들기 ① 시간 정하기**: 날짜별 일정과 같은 24시간 막대(일정 없는 곳 = 회색)에서 시작·완료 시각(오전/오후·시·5분 단위, 완료가 이르면 다음 날)으로 정해요.
  - 막대의 회색 곳을 누르면 그 1시간, 고른 칸 양 끝 ‹ › 손잡이를 끌거나 화살표 키로 **30분씩** 조절. 다른 일정 경계에서 멈춰요(`fitToFree`). 5분 단위는 시각 칸에서.
  - 이미 일정이 있는 시간이면 "이미 일정이 있는 시간이에요" 팝업(숙소는 예외). 시간표 줄에서도 ✏️ 이름 바꾸기.
- **일정 만들기 ② 일정 선택**: 검색칸("일정 추가하기"), 공용 일정 24가지(취침·식사·공항 이동·환전·eSIM 등, `src/domain/commonItems.ts`, 기본 접힘), 샘플 정보(기본 접힘), 검색 후 **Enter = "이 일정 추가하기"**. 맵 검색 버튼 강조, 폼의 "머무는 시간" 칸 삭제, 버튼 이름 "일정 추가".
- **숙소**: 체크인 날짜·시각과 체크아웃 날짜·시각을 따로 골라요(여행 전체가 아니어도 됨, 기본은 다른 숙소 체크아웃 날부터 1박, 겹치면 경고). 여행 뼈대의 숙소 줄은 접었다 펴고, 주소 고치기·복사.
- **항공편**: "왕복 항공편 설정" 한 창에서 가는 편 → 오는 편. 편명 없이도 시각만 적어 넣기, 편명으로 불러오기(AeroDataBox, 키 있을 때만), 도착 정보가 없거나 못 찾으면 이유·사과 팝업. 하루를 09–21로 고정하지 않고 항공편이 하루의 시작·끝을 정해요(`src/domain/dayPlan.ts`).
- **담은 장소**: 시각 칩에서 "고정" 글자 빼고 누르면 시각 바꾸기(숙소는 체크인/체크아웃 표시).
- **여행 요약**: 현지 시간대·내 시간과의 시차·지금 현지 시각(내 시각).
- 시각 고르기 단추 "다 골랐어요" → "적용".

### 다이어리
- 여행 단계별 배치(떠나기 전·여행 중·다녀온 뒤), 오늘 일정 카드, 여행 경비 카드(계획/진행/결산), 항공편 카드(탑승권 모양), 준비물 체크리스트, 사진 동선(`photoStops`·`PhotoRoute`).
- 책장: 사진이 생기면 표지 무작위, "열기".
- 여행 수정은 2단계(시간 설정 → 여행 계획 → 변경 저장, `EditFlowBar`). "준비하며 쓰기"는 다이어리에서만.

### 여행 경비 (`src/features/expenses/*`, `src/domain/expenses.ts`)
- 건마다 통화, 원화 합계는 사용자가 적은 환율로만(추측 환율 없음), 나누기·정산(송금 횟수 최소), 분류별 막대.

### 홈
- **함께한 사진 카드 삭제**(코드·테스트 포함). 저장된 홈 배치에 `photos`가 있으면 모르는 카드로 보고 버려요.
- **캘린더가 두 줄 높이**로 가운데(1200px 이상, `TALL_WIDGETS`, 줄이 늘면 한 줄짜리로). 날짜별 보기는 한 달 격자 위·고른 날 상세 아래.
- 캘린더는 **예정된 여행의 시작일 기준**으로 열려요(그 날을 골라 둠). 없으면 오늘.
- 다음 여행 카드: 사진이 없으면 **여행지 일정 샘플 사진**(예: 보홀 → 초콜릿 힐, "샘플 사진" + 출처 툴팁). 항공편·빠른 채우기는 사진·이름으로 쓰지 않아요. D-day 글자 키움.
- 첫 화면 우선순위 사진 = 다음 여행 카드 사진(`src/app/lcpHint.ts` FIRST_RUN_HINTS 함께 바뀜).

### 탐색
- 이달의 추천 점수: 안전 20 · 날씨 20 · 시기 볼거리 30(기본 10 + 볼거리·인기·축제·현지 축제). `src/domain/monthlyPicks.json`·`monthlyAll/*.json`(형식 유지: monthlyPicks는 indent 1·끝 줄바꿈 없음, monthlyAll은 한 줄), `docs/research/monthly-picks.md`. 분류 메뉴(`CategoryMenu`).

### 지도·장소
- 구글 지도(키 있을 때, 없으면 OpenStreetMap 그대로): `src/platform/googleMaps.ts`, `geocode.ts`, `src/ui/GoogleMapView.tsx`.
- 도시별 샘플 장소 + 위키미디어 공용 사진 154장과 출처(`citySamples.ts`, `citySamples.generated.json`, `samplePhotoCredits.json`, `public/img/places/`).

### 그 밖
- `src/ui/TimePicker.tsx`(누르기로 시각 고르기), `Dialog`의 "지금 나가면 저장되지 않아요" 확인, 디버그 패널 "여행 중·다녀온 샘플" 버튼.
- `.claude/agents/ios-debugger.md` 추가.

### 지운 파일
`src/features/home/PhotoReelCard.tsx`, `src/features/home/photoReel.ts`, `src/features/trips/PreTripPanel.tsx`, `tests/e2e/home-photos.spec.ts`, `tests/unit/features/homePhotoReel.test.ts`

## 6. 환경 변수 (Vercel · 로컬 `.env.local`, 저장소에 올리지 않기)

| 이름 | 없으면 | 주의 |
|---|---|---|
| `VITE_GOOGLE_MAPS_API_KEY` | OpenStreetMap(Leaflet)·Nominatim | 공개 키예요. 구글 콘솔에서 웹사이트 주소 + Maps JavaScript API·Places API (New)로 꼭 제한 |
| `VITE_GOOGLE_MAPS_MAP_ID` | 개발용 DEMO_MAP_ID | 선택 |
| `VITE_FLIGHT_API_KEY` | "편명으로 불러오기" 버튼 없음 | RapidAPI 키가 브라우저에 들어가요. 공개 배포 전에 서버 함수로 옮기는 게 좋아요 |

## 7. 테스트·검증

- 명령: `npm run verify`(타입·린트·유닛: 서울 시간대 전체 + 뉴욕 시간대 domain), e2e는 `npm run e2e`(= `scripts/e2e.sh`, 워커 3).
  - 환경에 지도·항공 키가 있으면 구글 지도로 바뀌어 기대값이 달라져요. e2e는 키를 비운 채로 돌려요: `VITE_GOOGLE_MAPS_API_KEY=' ' VITE_GOOGLE_MAPS_MAP_ID=' ' VITE_FLIGHT_API_KEY=' ' npm run e2e`
- 로컬 마지막 결과: e2e 1404 통과 · 실패 0(54 건너뜀). 유닛 1172 통과(서울), domain 466 통과(뉴욕).
  - 유닛 1개 실패는 `staticScan.test.ts`의 "로컬 환경 파일(.env.local)이 저장소에 없어요" — 로컬에 키 파일이 있어서예요. 클라우드에는 없어서 통과해야 정상이에요.
- 부하에 흔들릴 수 있는 검사: `regression-p01-p13` P1 "홈 LCP < 3.5s"(병렬 실행 중 가끔 3.5~3.9s, 혼자 돌리면 통과).

## 8. 남은 일·주의

- main이 11/26 이후 바뀌었으면 `--3way`로 합치고, 충돌은 이 문서의 의도대로 풀어요. 특히 `types.ts`·`src/data/**`는 추가만 했는지 다시 확인.
- 네이티브 앱(Capacitor) 쪽: 새 칸은 모두 선택 칸이라 옛 앱이 읽어도 깨지지 않아요. 구글 지도 CSP·키 제한은 앱용 설정이 따로 필요할 수 있어요.
- 같이 편집(협업) 작업은 아직 시작하지 않았어요(경비는 지금 여행 단위 최신 우선 병합).
- 사용자 규칙: 답변·문서는 한국어 해요체, 설치·추가·삭제 전에는 예/아니오로 먼저 묻기.
