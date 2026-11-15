# 작은 글자 점검 (5회차 3차)

화면에 그려지는 글자 중 13px보다 작은 것을 모두 찾아서, **어디서든 12px 이상**, **읽어야 행동할 수 있는 글자(이름표·단추·정보가 담긴 안내)는 13px 이상**으로 올렸어요. 12px은 날짜·개수·범례처럼 정말 부차적인 정보에만 남겼어요.

## 어떻게 찾았나요

- **소스**: `src/**/*.css`의 `font-size`·`font` 선언을 선택자와 함께 뽑았어요(디버그 패널 제외). 토큰 `--fs-label`(11px)을 쓰는 곳도 포함해요.
- **실제 화면**: 데모 여행 4개로 16개 화면(홈·내 여행·계획 두 탭·캘린더·다이어리·탐색·통계·설정·프로필·알림·새 여행·약관·로그인)을 라이트/다크 × 1280×800/390×844로 열고, 화면을 내려 가며 보이는 글자 중 14px 미만을 모두 모았어요. 대비는 `tests/e2e/contrast.ts`와 같은 방법(글자를 투명하게 한 스크린샷의 가장 밝은·어두운 픽셀)으로 쟀어요.
- SVG 글자(세계지도 도시 이름 `LABEL_FONT`, 경로 도식 번호, 대체 지도 핀 번호)도 같이 봤어요.

## 결과 요약

| | 선언 수 | 처리 |
|---|---|---|
| 11px (토큰 `--fs-label` 17곳 포함) | 58 | 54곳 → 12px, 4곳 → 13px(계획 입력 묶음 이름 `.fieldset legend`·일정에 못 넣은 이유·여행 기간 달력 아래 안내·표지 사진 이름) · 토큰 `--fs-label` 11 → 12px |
| 12px | 118 | 55곳 → 13px(단추·이름표·입력 안내·오류·경고·빈 상태 안내·메뉴·링크), 63곳은 12px 그대로(부차 정보) |
| SVG (위 숫자에 포함) | 3 | 세계지도 도시 이름 11 → 12px(`LABEL_FONT`도 12로, 이름 놓기 계산이 맞게), 경로 도식 번호·대체 지도 핀 번호 11 → 12px |
| 디버그 패널 | 1 | 11 → 12px (12px 하한 검사에 걸려서) |

- 공통 부품에서 바뀐 것: 칩 `.chip`, 작은 단추 `.buttonSmall`, 입력 이름표 `.fieldLabel`·안내 `.fieldHint`·오류 `.fieldError`, 안내 상자 `.note`, 토스트 단추, 지도 툴팁·실패 안내, 경로 도식 "원래 크기" 단추가 모두 13px이에요.
- **12px로 남긴 것(부차 정보)**: 날짜·기간(`tripChipName`·`bookDates`·`countryMeta` 등), 개수(`count`·`sectionCount`·`dayCount`), D-day 표시, 진행 정도(`progress`·`bookProgress`), 범례(`legend`·`mapLegend`), 그래프 축·값, 상태 표시(`saveIdle`·`todo`), 저작권 줄(`legal`), 지도 마커 번호.
- **한 화면 홈**: 1280×800·1440×900에서 그대로 한 화면이에요(`home*.spec` 통과). 다음 여행 카드의 장소 칩이 13px로 커져 첫 칩이 잘리던 것은 그 줄의 칩 좌우 여백을 12 → 9px, 사이 6 → 4px로 줄여 맞췄어요.
- **회귀 검사**: 11px 하한 검사 세 곳(`tests/unit/regression/p01-p13.test.ts` P4, `tests/e2e/home.spec.ts`, `tests/e2e/regression-p01-p13.spec.ts` P4)을 12px 하한으로 올렸어요.

## 대비 메모

- 표의 대비는 같은 선택자가 보인 모든 자리 중 **가장 나쁜 값**이에요. 아래 값은 확인해 보니 실제 문제가 아니었어요.
  - 지역 둘러보기 옆 슬라이드(카드 밖으로 살짝 보이는 다음 장)의 글자, SVG 글자(흰 테두리를 그리는 지도 이름·원 안의 번호)는 측정 방법상 낮게 나와요.
  - 닫힌 `<details>` 안 글자(새 여행 "홈 화면에 동그란 아바타로 보여요."), 비활성 단추(설정 "기본값으로", opacity 0.5)는 대비 기준에서 빠져요.
  - 모바일 아래 메뉴의 흐린 가장자리와 겹친 순간에 잰 값(다이어리 빈 상태 다크 3.29)은 그 자리에서 다시 재면 6.7:1이에요.
- 실제로 고친 것: 계획 화면 오른쪽 칸 맨 아래 안내("이동 시간은 직선거리로 계산해요…")가 모바일 다크에서 밝은 배경 사진 위 3.44:1 → 카드 판을 깔아 해결. 라이트 지도에서 연두 마커가 밝은 지도와 1.1:1 → 바깥 진한 테두리(1.5px)를 둘러 4.4:1 이상.

## 전체 표

| 파일 | 선택자 | 전 → 후 | 보이는 곳 | 대비 라이트 / 다크 (픽셀 최저, 고친 뒤) |
|---|---|---|---|---|
| app/Shell.module.css | `.legal` | 12 (그대로) | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| app/Shell.module.css | `.saveIdle, .saveBusy` | 12 (그대로) | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/calendar/calendar.module.css | `.bar` | 11 → **12** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/calendar/calendar.module.css | `.counts` | 11 → **12** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/calendar/calendar.module.css | `.legend` | 12 (그대로) | 새 여행 | 8.3 / 8.88 |
| features/calendar/calendar.module.css | `.rowTime` | 12 (그대로) | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/calendar/calendar.module.css | `.rowTrip` | 11 → **12** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/calendar/calendar.module.css | `.sectionTitle` | 12 → **13** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/calendar/calendar.module.css | `.tripMeta` | 12 (그대로) | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/calendar/calendar.module.css | `.weekday` | 12 (그대로) | 새 여행, 캘린더 | 6.15 / 5.25 |
| features/calendar/calendar.module.css | `@media (max-width: 767px) > .counts` | 11 → **12** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/calendar/calendar.module.css | `@media (max-width: 767px) > .num` | 12 (그대로) | 캘린더 | 6.08 / 7.51 |
| features/diary/diary.module.css | `.bannerMeta` | 12 (그대로) | 내 여행, 다이어리 | 8.38 / 8.77 |
| features/diary/diary.module.css | `.bannerStats` | 12 (그대로) | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/diary/diary.module.css | `.check` | 12 → **13** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/diary/diary.module.css | `.dayChip` | 12 → **13** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/diary/diary.module.css | `.dayChipNum` | 11 → **12** | 다이어리 | 9.08 / 6.97 |
| features/diary/diary.module.css | `.dayNumber` | 11 → **12** | 계획, 다이어리 | 5.3 / 7.98 |
| features/diary/diary.module.css | `.dayZone` | 11 → **12** | 다이어리 | 6.57 / 6.71 |
| features/diary/diary.module.css | `.importLead` | 12 → **13** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/diary/diary.module.css | `.legend` | 12 (그대로) | 새 여행 | 8.3 / 8.88 |
| features/diary/diary.module.css | `.lightCount` | 11 → **12** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/diary/diary.module.css | `.lightEvidence` | 11 → **12** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/diary/diary.module.css | `.lightMissingBody` | 12 → **13** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/diary/diary.module.css | `.notesDate` | 12 (그대로) | 다이어리 | 6.57 / 6.62 |
| features/diary/diary.module.css | `.notesStatus` | 11 → **12** | 다이어리 | 6.48 / 6.43 |
| features/diary/diary.module.css | `.preTripSub` | 12 (그대로) | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/diary/diary.module.css | `.progressList` | 12 → **13** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/diary/diary.module.css | `.reviewHint` | 12 → **13** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/diary/diary.module.css | `.reviewReason` | 12 → **13** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/diary/diary.module.css | `.reviewWhen` | 12 (그대로) | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/diary/diary.module.css | `.statusChip` | 11 → **12** | 다이어리 | 9.35 / 9.35 |
| features/diary/diary.module.css | `.storyCount` | 11 → **12** | 다이어리 | 6.78 / 5.7 |
| features/diary/diary.module.css | `.storyEmpty` | 12 → **13** | 다이어리 | 4.88 / 3.29 |
| features/diary/diary.module.css | `.storyTitle` | 11 → **12** | 다이어리 | 6.06 / 5.24 |
| features/diary/diary.module.css | `.stripMore` | 11 → **12** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/diary/diary.module.css | `.summaryGrid dt` | 11 → **12** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/diary/diary.module.css | `.summaryLine` | 12 (그대로) | 다이어리 | 7.79 / 9.28 |
| features/diary/diary.module.css | `.thumbMissing` | 11 → **12** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/diary/diary.module.css | `.tlHead` | 11 → **12** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/diary/diary.module.css | `.tlMeta` | 12 (그대로) | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/diary/diary.module.css | `.tlSub` | 12 (그대로) | 다이어리 | 7.32 / 5.7 |
| features/diary/diary.module.css | `.todayTag` | 11 → **12** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/diary/diary.module.css | `.visitMemo` | 12 → **13** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/diary/diary.module.css | `@media (max-width: 560px) > .tlTime` | 12 (그대로) | 다이어리 | 13.54 / 10.7 |
| features/diary/shelf.module.css | `.bookDates` | 12 (그대로) | 다이어리 | 9.06 / 7.05 |
| features/diary/shelf.module.css | `.bookMeta` | 12 (그대로) | 다이어리 | 12.44 / 14.26 |
| features/diary/shelf.module.css | `.bookPlan` | 12 (그대로) | 다이어리 | 9.06 / 7.05 |
| features/diary/shelf.module.css | `.bookProgress` | 12 (그대로) | 다이어리 | 14.85 / 8.86 |
| features/diary/shelf.module.css | `.count` | 11 → **12** | 내 여행, 다이어리 | 9.06 / 7.06 |
| features/diary/shelf.module.css | `.counts` | 12 (그대로) | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/diary/shelf.module.css | `.cta` | 12 → **13** | 다이어리, 캘린더 | 8.4 / 6.97 |
| features/diary/shelf.module.css | `.found` | 12 (그대로) | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/explore/explore.module.css | `.choiceHint` | 12 → **13** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/explore/explore.module.css | `.destCountry` | 12 (그대로) | 탐색 | 6.27 / 7.01 |
| features/explore/explore.module.css | `.label` | 11 → **12** | 설정, 탐색, 통계 | 6.15 / 4.94 |
| features/explore/explore.module.css | `.legend` | 12 (그대로) | 새 여행 | 8.3 / 8.88 |
| features/explore/explore.module.css | `.mineMeta` | 12 (그대로) | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/explore/explore.module.css | `.pickMeta` | 12 (그대로) | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/explore/explore.module.css | `.privacyBox` | 12 → **13** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/explore/explore.module.css | `.sectionCount` | 12 (그대로) | 탐색 | 9.75 / 11.21 |
| features/home/home.module.css | `.avatar` | 11 → **12** | 홈 | 9.08 / 6.97 |
| features/home/home.module.css | `.bandLabel` | 11 → **12** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/home/home.module.css | `.caption` | 12 (그대로) | 홈 | 5.69 / 5.69 |
| features/home/home.module.css | `.captionSub` | 11 → **12** | 홈 | 6.68 / 6.68 |
| features/home/home.module.css | `.dateEmpty` | 12 (그대로) | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/home/home.module.css | `.dateHead` | 11 → **12** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/home/home.module.css | `.dateItems` | 12 (그대로) | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/home/home.module.css | `.dateMore` | 11 → **12** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/home/home.module.css | `.dateTripDay` | 11 → **12** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/home/home.module.css | `.dday` | 12 (그대로) | 내 여행, 홈 | 10.37 / 9.26 |
| features/home/home.module.css | `.editHiddenLabel` | 12 → **13** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/home/home.module.css | `.editHint` | 12 → **13** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/home/home.module.css | `.editOverflow` | 12 → **13** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/home/home.module.css | `.editPos` | 12 (그대로) | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/home/home.module.css | `.editSize` | 12 → **13** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/home/home.module.css | `.headSelect select` | 12 → **13** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/home/home.module.css | `.month` | 11 → **12** | 홈 | 6.15 / 7.76 |
| features/home/home.module.css | `.moreButton` | 12 → **13** | 홈 | 14.85 / 8.88 |
| features/home/home.module.css | `.moreItem` | 12 → **13** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/home/home.module.css | `.reelMeta` | 12 (그대로) | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/home/home.module.css | `.reelPanelLabel` | 12 → **13** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/home/home.module.css | `.reelPanelNote` | 12 → **13** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/home/home.module.css | `.reelPos` | 12 (그대로) | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/home/home.module.css | `.reelSelect select` | 12 → **13** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/home/home.module.css | `.regionMeta` | 12 → **13** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/home/home.module.css | `.regionNote` | 11 → **12** | 홈 | 6.48 / 6.43 |
| features/home/home.module.css | `.regionPos` | 12 (그대로) | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/home/home.module.css | `.regionSelect select` | 12 → **13** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/home/home.module.css | `.regionSummary` | 12 (그대로) | 홈 | 1.01 / 4.3 |
| features/home/home.module.css | `.statLabel` | 11 → **12** | 홈 | 6.29 / 7.01 |
| features/home/home.module.css | `.textLink` | 12 → **13** | 홈 | 7.84 / 10.16 |
| features/home/home.module.css | `.todayStatus` | 11 → **12** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/home/home.module.css | `.todayTime` | 12 (그대로) | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/home/home.module.css | `.tripChipDashed` | 12 → **13** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/home/home.module.css | `.tripChipDate` | 11 → **12** | 홈 | 7.1 / 5.17 |
| features/home/home.module.css | `.tripChipName` | 12 (그대로) | 홈 | 9.06 / 7.06 |
| features/home/home.module.css | `@media (min-width: 1200px) > .dateMore` | 11 → **12** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/home/home.module.css | `@media (min-width: 1200px) > .dateNumber` | 11 → **12** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/legal/legal.module.css | `.todo` | 12 (그대로) | 약관 | 14.85 / 8.76 |
| features/notifications/NotificationBell.module.css | `.badge` | 11 → **12** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/notifications/notifications.module.css | `.meta` | 12 (그대로) | 내 여행, 프로필 | 6.24 / 7.5 |
| features/plan/plan.module.css | `.chipCount` | 11 → **12** | 계획 | 10.66 / 10.44 |
| features/plan/plan.module.css | `.conflictButton` | 12 → **13** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/plan/plan.module.css | `.conflictError, .conflictWarn` | 12 → **13** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/plan/plan.module.css | `.dayCount` | 11 → **12** | 계획 | 6.02 / 7.01 |
| features/plan/plan.module.css | `.dayEmpty` | 12 → **13** | 계획 | 6.23 / 7.01 |
| features/plan/plan.module.css | `.dayNumber` | 11 → **12** | 계획, 다이어리 | 5.3 / 7.98 |
| features/plan/plan.module.css | `.dayNumberOut` | 11 → **12** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/plan/plan.module.css | `.daySummary` | 12 (그대로) | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/plan/plan.module.css | `.fieldset legend` | 11 → **13** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/plan/plan.module.css | `.fineNote` | 12 (그대로) | 계획 | 10.19 / 5.88 |
| features/plan/plan.module.css | `.legend` | 11 → **12** | 새 여행 | 8.3 / 8.88 |
| features/plan/plan.module.css | `.localLabel` | 12 → **13** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/plan/plan.module.css | `.localLang` | 12 (그대로) | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/plan/plan.module.css | `.previewList` | 12 → **13** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/plan/plan.module.css | `.resultMeta` | 11 → **12** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/plan/plan.module.css | `.rowEnd` | 11 → **12** | 계획 | 7.21 / 5.27 |
| features/plan/plan.module.css | `.rowMeta` | 11 → **12** | 계획 | 7.21 / 5.27 |
| features/plan/plan.module.css | `.tdLead` | 12 → **13** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/plan/plan.module.css | `.travel` | 11 → **12** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/plan/plan.module.css | `.unplacedInline` | 12 → **13** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/plan/plan.module.css | `.unplacedReason` | 11 → **13** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/profile/profile.module.css | `.meta` | 12 → **13** | 내 여행, 프로필 | 6.24 / 7.5 |
| features/settings/BackupCard.module.css | `.estimate` | 12 → **13** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/settings/settings.module.css | `.desc` | 12 → **13** | 설정 | 6.19 / 7.01 |
| features/settings/settings.module.css | `.label` | 11 → **12** | 설정, 탐색, 통계 | 6.15 / 4.94 |
| features/shared/shared.module.css | `.cardCountry` | 12 (그대로) | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/shared/shared.module.css | `.cardFoot` | 12 (그대로) | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/shared/shared.module.css | `.dayCount` | 12 (그대로) | 계획 | 6.02 / 7.01 |
| features/shared/shared.module.css | `.fine` | 12 (그대로) | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/shared/shared.module.css | `.itemMeta` | 12 (그대로) | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/shared/shared.module.css | `.itemNo` | 12 (그대로) | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/stats/stats.module.css | `.axisLabel` | 12 (그대로) | 통계 | 6.19 / 7.01 |
| features/stats/stats.module.css | `.countryMeta` | 12 (그대로) | 통계 | 7.21 / 5.34 |
| features/stats/stats.module.css | `.label` | 11 → **12** | 설정, 탐색, 통계 | 6.15 / 4.94 |
| features/stats/stats.module.css | `.value` | 12 (그대로) | 통계 | 12.76 / 11.66 |
| features/trip-editor/editor.module.css | `.badge` | 12 (그대로) | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/trip-editor/editor.module.css | `.calFoot` | 11 → **13** | 새 여행 | 7.22 / 5.25 |
| features/trip-editor/editor.module.css | `.calHint` | 12 → **13** | 새 여행 | 7.22 / 5.25 |
| features/trip-editor/editor.module.css | `.coverLabel` | 11 → **13** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/trip-editor/editor.module.css | `.groupLabel` | 12 → **13** | 새 여행 | 8.39 / 8.51 |
| features/trip-editor/editor.module.css | `.legend` | 12 → **13** | 새 여행 | 8.3 / 8.88 |
| features/trip-editor/editor.module.css | `.mutedNote` | 12 → **13** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/trip-editor/editor.module.css | `.optional` | 12 (그대로) | 새 여행 | 6.67 / 6.43 |
| features/trip-editor/editor.module.css | `.settingsLine` | 12 (그대로) | 새 여행 | 8.31 / 8.51 |
| features/trip-editor/editor.module.css | `.summaryLabel` | 11 → **12** | 새 여행 | 7.22 / 5.25 |
| features/trip-editor/editor.module.css | `.weekday` | 11 → **12** | 새 여행, 캘린더 | 6.15 / 5.25 |
| features/trips/trips.module.css | `.count` | 12 (그대로) | 내 여행, 다이어리 | 9.06 / 7.06 |
| features/trips/trips.module.css | `.dday` | 12 (그대로) | 내 여행, 홈 | 10.37 / 9.26 |
| features/trips/trips.module.css | `.ddayChip` | 12 (그대로) | 내 여행 | 10.37 / 9.26 |
| features/trips/trips.module.css | `.origin` | 12 (그대로) | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/trips/trips.module.css | `.preStatus` | 12 (그대로) | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| features/trips/trips.module.css | `.progress` | 12 (그대로) | 내 여행 | 7.87 / 9.28 |
| ui/TileMap.module.css | `.attribution` | 11 → **12** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| ui/TileMap.module.css | `.emptyNote` | 12 → **13** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| ui/TileMap.module.css | `.failNote` | 12 → **13** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| ui/TileMap.module.css | `.listBadge` | 11 → **12** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| ui/TileMap.module.css | `.listEmpty` | 12 → **13** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| ui/TileMap.module.css | `.marker` | 12 (그대로) | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| ui/TileMap.module.css | `.smallButton` | 12 → **13** | 계획 | 13.76 / 8.08 |
| ui/TileMap.module.css | `.vectorPin text` | 11 → **12** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| ui/ui.module.css | `.buttonSmall` | 12 → **13** | 계획, 내 여행, 다이어리, 설정, 알림, 약관, 캘린더, 홈 | 1.78 / 5.14 |
| ui/ui.module.css | `.chip` | 12 → **13** | 계획, 내 여행, 다이어리, 새 여행, 설정, 캘린더, 탐색, 통계, 홈 | 1.08 / 4.3 |
| ui/ui.module.css | `.fieldError` | 12 → **13** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| ui/ui.module.css | `.fieldHint` | 12 → **13** | 새 여행, 설정, 프로필 | 3.12 / 3.91 |
| ui/ui.module.css | `.fieldLabel` | 12 → **13** | 로그인, 새 여행, 설정, 프로필 | 1.94 / 5.33 |
| ui/ui.module.css | `.mapCityLabel` | 11 → **12** | 통계, 홈 | 5.78 / 1.02 |
| ui/ui.module.css | `.mapLegend` | 11 → **12** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| ui/ui.module.css | `.mapState` | 12 → **13** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| ui/ui.module.css | `.mapTooltip` | 12 → **13** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| ui/ui.module.css | `.note` | 12 → **13** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| ui/ui.module.css | `.routeNote` | 11 → **12** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| ui/ui.module.css | `.routeNum` | 11 → **12** | 홈 | 1.64 / 1.17 |
| ui/ui.module.css | `.routeReset` | 12 → **13** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
| ui/ui.module.css | `.toastAction` | 12 → **13** | (이번 점검 화면에서 안 보임: 대화상자·빈 상태·편집 모드 등) | – / – |
