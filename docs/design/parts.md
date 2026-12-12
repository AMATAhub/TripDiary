# 갈아 끼우는 화면 조각(파츠)과 기능 스위치(플래그)

새 UI(New-Test)부터 화면을 "조각" 단위로 만들어요. 조각마다 옛 디자인(`classic`)과 새 디자인(`tripi`)을 같이 두고, 사용자가 고른 쪽을 끼워요. 새 UI에서 더한 작은 기능은 "플래그"로 따로 켜고 꺼요.

목표는 세 가지예요.

- 마음에 들지 않는 조각만 옛 디자인으로 되돌릴 수 있어요. 코드를 되돌리거나 배포를 다시 하지 않아요.
- 조각을 더하거나 빼는 일이 파일 두세 개 안에서 끝나요.
- 어떤 조각과 기능이 있는지 한 파일(`src/parts/registry.ts`)만 보면 알 수 있어요.

## 구조

| 파일 | 하는 일 |
| --- | --- |
| `src/parts/registry.ts` | 조각(`UI_PARTS`)과 플래그(`FEATURE_FLAGS`) 목록. 이름·화면·두 디자인 설명·처음 값 |
| `src/parts/store.ts` | 고른 값 저장(이 기기 localStorage `tripi:parts`), `useSkin`·`useFlag`, `?ui=` 주소 |
| `src/parts/Skinned.tsx` | `skinned(id, { classic, tripi })`, `SkinOnly`, 빈 조각 `Nothing` |
| `src/features/settings/DesignTab.tsx` | 설정 › 디자인 탭. 목록을 그대로 읽어 조각마다 새/옛, 플래그마다 스위치 |
| `src/ui/tripi.tsx` | 새 디자인 공통 부품: `PhotoCover`, `StatStrip`, `Timeline`, `StatusPill`, `FloatingAction` |

고르는 순서는 **주소 `?ui=classic|tripi` > 사용자가 고른 값 > 처음 값(새 디자인)** 이에요. 주소 값은 저장하지 않아서 비교해 볼 때 써요.

## 조각 하나 더하기

1. `registry.ts`의 `UI_PARTS`에 한 줄을 더해요. id는 `화면.자리` 꼴(`home.next`)로 써요.
2. 기능 폴더에 두 컴포넌트를 둬요. 같은 props를 받아요.
   - 옛 디자인이 없던 자리(새로 생긴 머리 부분 등)는 `classic: Nothing`을 써요.
   - 파일 이름은 `XxxClassic.tsx`·`XxxTripi.tsx`, 작은 머리 조각은 `Head.tsx` 하나에 둬요.
3. 화면에서 감싸 내보내요.

```tsx
export const NextTripCard = skinned('home.next', { classic: NextTripCardClassic, tripi: NextTripCardTripi });
```

4. 한 컴포넌트 안에서 일부만 다르면 `useSkin('id') === 'tripi'`로 나눠요(다이어리 책장, 통계 숫자).
5. 스타일은 그 기능의 CSS 모듈에 `/* 새 디자인(조각 id) */` 주석을 달고 더해요. 옛 디자인 클래스는 지우지 않아요.

## 조각 빼기(한쪽으로 정하기)

1. 남길 컴포넌트를 바로 쓰고 `skinned(...)` 줄을 지워요.
2. 버릴 컴포넌트 파일과 그 CSS 클래스를 지워요.
3. `registry.ts`에서 줄을 지워요. 저장된 값에 남은 옛 id는 읽을 때 버려져요(`parseChoice`).

## 플래그

- 새 UI의 작은 기능(첫날 일정 미리 보기, 다이어리 숫자 요약, 분홍 버튼 하나 규칙)을 따로 켜고 꺼요.
- `FEATURE_FLAGS`에 한 줄 더하고 화면에서 `useFlag('id')`로 읽어요.
- 데이터·서버 동작을 바꾸는 기능에는 쓰지 않아요. 화면에 보이는 것만 켜고 꺼요.

| id | 화면 | 켜면 |
| --- | --- | --- |
| `home.firstDay` | 홈 | 다음 여행 카드 아래 첫날 일정 3개 |
| `plan.onePink` | 여행 계획 | 일정이 있으면 "다시 추천"을 흰 버튼으로 |
| `plan.rowPhotos` | 여행 계획 | 일정 줄에 큰 시각·장소 사진·종류와 머무는 시간, 폰에서도 사이에 이동 시간. `plan.summary`가 새 디자인일 때만 |
| `plan.addFab` | 여행 계획 | 날짜별 일정에서 떠 있는 분홍 "일정 추가"(장소 찾기로 바로). 켜지면 "변경 저장"·"다시 추천"은 흰 버튼. `plan.summary`가 새 디자인일 때만 |
| `diary.summary` | 다이어리 | 책장 위 숫자 요약 |
| `diary.tabs` | 다이어리 | 다녀온 여행·떠나기 전을 전환 버튼으로 한 칸씩 |
| `diary.memories` | 다이어리 | 가장 최근 다녀온 여행 큰 표지 안에 마지막 감상 한 줄과 사진 4장 |
| `calendar.monthTrips` | 캘린더 | 날짜 칸 아래 보고 있는 달에 걸친 여행 줄(작은 사진·D-day). `calendar.day`가 새 디자인일 때만 |
| `stats.plannedYears` | 통계 | 연도별 여행 일수에 아직 오지 않은 여행 날을 연두 막대로 쌓아요. `stats.head`가 새 디자인일 때만 |
| `editor.popular` | 새 여행 | 나라·도시 아래 이 달 가기 좋은 도시 6곳 사진 칸(누르면 넣고 다시 누르면 빼요). `editor.head`가 새 디자인일 때만 |
| `editor.stickyBar` | 새 여행 | 이름·기간 미리 보기와 "여행 만들기"를 화면 아래에 붙여 둬요. `editor.head`가 새 디자인일 때만 |
| `settings.quietButtons` | 설정 | 권한 탭의 "허용 요청"·"사진 고르러 가기"를 흰 버튼으로. `settings.nav`가 새 디자인일 때만 |

E2E에서 한 조각을 옛 디자인으로 고정하려면 `test.use({ parts: { 'home.calendar': 'classic' } })`를 써요(`tests/e2e/fixtures.ts`).

## 지금 있는 조각

| id | 화면 | 새 디자인 |
| --- | --- | --- |
| `home.next` | 홈 | 다음 여행 사진 표지 + 숫자 요약 + 첫날 일정 |
| `home.calendar` | 홈 | 늘 펼친 작은 달력(여행 기간 색 띠) + 다가오는 여행 줄 목록. "기간 보기"로 바꾸면 옛 디자인과 같은 타임라인(사진 붙은 여행 칩, `PeriodTimeline` 공용) |
| `plan.summary` | 여행 계획 | 한 줄 머리말(작은 사진·이름·D-day·버튼) + 숫자 요약(일정·이동 합계·예산·현지 시각) |
| `diary.shelf` | 다이어리 | 숫자 요약, 다녀온 여행 먼저, 최근 여행 넓게 |
| `trips.list` | 내 여행 | 전환 버튼·사진 카드(⋯ 메뉴), 좁은 화면은 둘째부터 한 줄과 준비 막대 |
| `calendar.head` | 캘린더 | 이번 달·올해 여행, 다음 여행 D-day |
| `calendar.day` | 캘린더 | 고른 날짜: 몇 일 차 머리말·"일정 보기"·시각과 장소 사진 줄(폰은 달력 아래 시트처럼) |
| `explore.pick` | 탐색 | 사진 순위 카드(순위·점수·도시, 한 줄 이유·예산·"여행 만들기") |
| `stats.head` | 통계 | 큰 숫자 세 칸 두 줄 |
| `settings.head` | 설정 | 저장 위치·테마·글자 크기·디자인 상태 알약 |
| `settings.nav` | 설정 | 넓은 화면(1100px 이상)은 왼쪽 세로 메뉴(위·아래 화살표), 폰은 가로 탭 그대로 |
| `profile.head` | 프로필 | 내 사진 표지 + 이름 + 숫자 세 개 |
| `profile.body` | 프로필 | "이름·사진 바꾸기" 버튼 뒤로 접은 편집 칸, 옆에 최근 여행·바로가기 |
| `notifications.head` | 알림 | 안 읽음·전체·알림 상태 숫자 |
| `notifications.off` | 알림 | 꺼져 있을 때 내 여행으로 만든 알림 예시 세 개와 "알림 켜기" |
| `auth.head` | 로그인 | 로그인하면 좋은 점 세 가지 |
| `editor.head` | 새 여행 | 어디로·언제·이름 단계 막대 |

## 지킬 것

- 두 디자인은 같은 데이터·같은 동작을 써요. 버튼 이름, 링크 주소, `aria` 이름은 되도록 같게 둬요(E2E가 둘 다에 통해요).
- 분홍 버튼(주요 행동)은 화면에 하나예요.
- 고른 값은 이 기기에만 있어요. 서버·`Preferences`(공용 계약)에 넣으려면 먼저 `docs/PLATFORMS.md` §5에 적어요.
