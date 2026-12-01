# Google Play 그래픽 (Android 첫 출시)

작성 2026-11-29 · `docs/marketing/play-store-listing.md` §5(스크린샷)·§6(대표 그래픽)을 따라 만든 파일이에요. 게시와 제출은 하지 않았어요.

## 파일

| 파일 | 크기 | 형식 | 보이는 화면(경로) | 얹은 문구 |
| --- | --- | --- | --- | --- |
| `screenshot-01-home.png` | 1080×1920 | PNG 24비트(RGB) | 홈 `/` — 다음 여행 카드(파리 D-12, 일정 경로 도식, 앱이 그린 풍경 표지 "마레 지구 숙소 · 3박"), 캘린더 요약. 2026-11-29 다시 찍음(아래 9번) | 여행 한눈에 보기 |
| `screenshot-02-photo-map.png` | 1080×1920 | PNG 24비트 | 사진 흐름의 "이렇게 다니셨어요" 미리보기 — 요약 칩(사진 8장 · 2일 · 6곳)과 그림 여행 지도. `/diary?trip=demo-kyoto&flow=photos` | 사진 속 길이 지도로 |
| `screenshot-03-diary-route.png` | 1080×1920 | PNG 24비트 | 저장한 뒤 여행 다이어리 `/diary?trip=demo-kyoto`의 "사진 동선" 그림 지도(1일 차) | 다녀온 길을 다이어리에 |
| `screenshot-04-location-notice.png` | 1080×1920 | PNG 24비트 | 같은 흐름의 위치 정보 안내 — "사진 6장 중 5장에 위치 정보가 없어요." (`/diary?trip=demo-rome&flow=photos`, 저장하지 않음) | 위치가 없으면 알려드려요 |
| `screenshot-05-explore.png` | 1080×1920 | PNG 24비트 | 탐색 > 여행지 `/explore` — "11월 추천 TOP 10", 점수·예상 1인 경비 | 이번 달 어디 갈까요 |
| `screenshot-06-plan.png` | 1080×1920 | PNG 24비트 | 계획 `/plan?trip=demo-paris` 날짜별 일정 — 1일 차 타임라인, 고정 항공편, 일정 행, "이동 25분 · 추정 · 직선거리 기준" | 일정은 가볍게 짜요 |
| `screenshot-07-packing-flights.png` | 1080×1920 | PNG 24비트 | 떠나기 전 다이어리 `/diary?trip=demo-paris` — 오는 편 항공편 카드, 준비물 체크리스트(4/7 챙김) | 준비물과 항공편 한 곳에 |
| `screenshot-08-expenses.png` | 1080×1920 | PNG 24비트 | 계획의 여행 경비 탭 `/plan?trip=demo-paris&tab=expenses` — 쓴 돈(원화 환산), 예산 대비, 정산·환율 버튼, 날짜별 경비(EUR 환산 포함) | 경비도 나눠서 정산 |
| `feature-graphic-1024x500.png` | 1024×500 | PNG 24비트 | 왼쪽: 워드마크 `docs/brand/tripdiary-logo.svg` + 문구, 오른쪽: 02번과 같은 미리보기 화면(위쪽만 보이게 잘림). 배경 `#dcebf6` | 여행 계획부터 사진 기록까지 / 사진 속 위치로 그리는 나의 여행 지도 |
| `app-icon-512.png` | 512×512 | PNG 32비트(RGBA, 투명 없음) | `mobile/assets/icon.png`(1024×1024)을 줄인 것 | — |
| `scripts/*.cjs` | — | Node 스크립트 | 위 파일을 다시 만드는 스크립트(아래 "다시 만들기") | — |

문구는 모두 §5·§6의 문구 그대로예요. 03번 문구만 계획에 없어서 새로 썼어요(11자, 아래 참고).

## 어떻게 찍었나요

- 웹 빌드(`npm run build` → `npx vite preview --port 4310`)를 Playwright Chromium으로 열었어요. 화면 360×640, 배율 3(=1080×1920), `ko-KR`, `Asia/Seoul`, 라이트 테마, 모바일 터치.
- 데이터: `?debug=1`로 열어 `__ttotteona.store.clearAll()` 뒤 `demoTrips(4)`를 넣고, 찍을 때는 `?debug=0`으로 디버그를 꺼서 디버그 패널·개발용 표시가 보이지 않아요. 날짜는 촬영일(2026-11-29) 기준이에요(파리 12/11–14, 교토 11/5부터).
- 데모 파리 여행에는 원래 준비물·경비·항공편이 없어서, 넣기 전에 데이터로 더했어요(`scripts/mutate.cjs`): 왕복 항공편(편명 없음 → 화면에 "편명 미정"), 준비물 7개(4개 체크), 경비 5건(KRW·EUR, 환율 1 EUR = 1,500원), 예산 6,000,000원. 동행 이름(지우·민서)은 데모 데이터의 가상 이름이에요.
- 사진: 실제 사진은 쓰지 않았어요. 캔버스로 새로 그린 단순한 그림(탑, 단풍, 골목, 시장, 등불, 도리이, 대나무 숲)에 앱의 디버그 도구 `testPhotosFrom`이 만든 EXIF(촬영 시각·+09:00·GPS)를 그대로 옮겨 붙였어요. 교토 사진 8장은 기요미즈데라·산넨자카·니시키 시장·기온·후시미 이나리·아라시야마 좌표, 04번은 로마 여행 날짜로 위치 없는 사진 5장 + 위치 있는 1장이에요.
- 문구 띠: 앱 스크린샷 PNG를 손대지 않고, 배경 `#eaf4fb`·글자 `#182838`·강조 막대 `#c7469c`인 감싸는 HTML 페이지에 넣어 다시 찍었어요. 글꼴은 앱의 `public/fonts/pretendard.css`(Pretendard, OFL)예요. 앱 화면은 비율을 지킨 채 약 823×1464px로 줄어 들어가요(자르거나 덧칠하지 않음).
- 크기는 PIL로 확인했어요. 스크린샷·대표 그래픽은 알파 없는 RGB, 아이콘은 RGBA예요.

## 계획대로 못 했거나 바꾼 것

1. **§5의 2번(사진 고르기 단계, "사진만 고르면 시작해요")을 빼고 "다이어리 사진 동선"을 넣었어요.** 요청받은 8장 구성(홈, 일정, 사진 미리보기, 다이어리 사진 동선, 탐색, 준비물, 경비, 위치 안내)을 따랐어요. 03번 문구 "다녀온 길을 다이어리에"는 계획에 없던 새 문구라 마케팅 확인이 필요해요. 2번을 살리려면 03번 대신 넣으면 돼요(견본 지도 `SampleBoard.tsx`가 보이는 화면).
2. **사진 흐름은 "사진으로 여행 만들기"(`/diary?flow=photos`)가 아니라 데모 교토 여행 안의 "사진으로 흐름 채우기"로 찍었어요.** 저장 뒤 같은 여행의 다이어리 사진 동선(03번)까지 이어 보여 주려고요. 미리보기 단계("이렇게 다니셨어요", 그림 여행 지도)는 같은 화면이에요. 흐름 머리글 아래 부제가 여행 이름("교토 단풍 여행")이에요.
3. **4번은 위치 정보 안내만 썼어요.** "카메라 확인하기" 결과 대화상자(설정 `/settings?tab=permissions`, "시간과 위치가 모두 기록돼요")도 찍었지만 한 장에 둘 다 넣을 수 없어서 쓰지 않았어요. 원본은 아래 "다시 만들기"로 다시 얻을 수 있어요.
4. **화면 높이(640px) 때문에 한 장에 다 안 들어가는 것:** 1번 홈의 지도 카드(아래로 스크롤해야 보임, 좁은 화면에서는 달력도 "달력 펼치기"로 접혀 있음), 6번의 "장소 담기"·"고정하지 않은 일정 다시 추천" 배너(일정 행을 보이게 하려고 뺐음), 7번의 가는 편 카드(오는 편만 다 보임), 8번의 정산 결과(정산 버튼만 보이고 대화상자는 열지 않았음).
5. **"샘플" 칩(§5, AC-ID3-3):** 디버그 데모 여행(`demoTrips`)은 `isSample`이 아니어서 여행에는 "샘플" 칩이 붙지 않아요. 홈의 장소 사진에는 앱이 붙이는 "샘플 사진" 표시가 보여요. 데모 데이터에도 샘플 표시가 필요하다고 보면, 첫 실행 체험 샘플(`sampleKyotoTrip` 등)로 다시 찍어야 해요.
6. **Android 앱이 아니라 웹 화면이에요.** 같은 화면이지만 Android 상태 표시줄·시스템 바가 없고, 6번에는 웹 문구 "칸에 마우스를 올리거나 누르면 일정이 보여요"가 그대로 보여요. 제출 전 Android 빌드 화면과 다른 곳이 없는지 확인해 주세요.
7. **탐색(5번)은 촬영한 달(11월) 기준이에요.** 1위 부산의 행사 설명 "부산불꽃축제(2026년 11/7, 통상 11월 초)"는 앱 데이터 그대로라 촬영일에는 이미 지난 날짜예요. 다른 달에 찍으면 순위와 문구가 바뀌어요.
8. **아이콘과 로고는 확정 전이에요.** `mobile/assets/icon.png`는 커밋 기록상 "임시 아이콘 — P 로고"이고, `docs/brand/README.md`에 아이콘이 "P"처럼 읽힌다는 검토 사항과 앱 이름·로고 결정이 남아 있어요. 대표 그래픽의 워드마크도 같은 결정에 달려 있어요.
9. **01번 홈은 제3자 샘플 사진이 없게 다시 찍었어요(2026-11-29).** 처음 찍은 01번에는 홈 카드에 "루브르 박물관 · 샘플 사진"(`public/img/places/paris-1.jpg`, 출처 IGN, Licence Ouverte — 출처 표기 필요, `src/platform/samplePhotoCredits.json`)이 보였어요. 홈 카드에는 출처가 보이지 않아서, 데모 파리 여행에 앱의 생성 그림 표지(`cover: 'art:<여행 이름>'`)를 넣어 같은 크기(1080×1920)·같은 문구로 다시 만들었어요. 이제 사진 칸에는 그림 풍경과 "마레 지구 숙소 · 3박"이 보여요. 다른 7장과 대표 그래픽에는 `public/img/places/` 사진이 보이지 않아요(02–04번 사진은 캔버스 그림). 다시 만드는 명령은 아래 "다시 만들기"의 "01번만 … 다시 만들려면"에 있어요.
10. 평점·수상·사용자 수, 실존 브랜드 로고, 사람 얼굴, 실제 개인 정보는 넣지 않았어요. 항공편은 편명 없이 공항 코드만 써요.

## 다시 만들기

저장소 루트에서:

```bash
npm run build
npx vite preview --port 4310 --strictPort &   # 끝나면 서버를 꺼 주세요
python3 -c "from PIL import Image; Image.open('mobile/assets/icon.png').convert('RGBA').resize((512,512), Image.LANCZOS).save('docs/marketing/play-assets/app-icon-512.png')"
mkdir -p /tmp/play-shots/shots && cd /tmp/play-shots
node /path/to/TripDiary/docs/marketing/play-assets/scripts/capture.cjs   # shots/raw-*.png (앱 화면 원본)
node /path/to/TripDiary/docs/marketing/play-assets/scripts/compose.cjs   # 이 폴더의 스크린샷 8장 + 대표 그래픽
```

01번만 샘플 사진 없이 다시 만들려면(App Store 스크립트를 360×640으로 써요):

```bash
VW=360 VH=640 OUT=shots-play node /path/to/TripDiary/docs/marketing/app-store-assets/scripts/capture.cjs home
node /path/to/TripDiary/docs/marketing/app-store-assets/scripts/compose.cjs shots-play /path/to/TripDiary/docs/marketing/play-assets 360 640 play 01
```

위의 `capture.cjs`(이 폴더)로 전부 다시 찍으면 01번에 샘플 사진이 다시 들어가요. `capture.cjs`에 `home plan packing expenses explore camera notice flow` 중 일부를 넘기면 그 화면만 다시 찍어요. 원본(`raw-*.png`)은 작업 폴더의 `shots/`에 남고, 저장소에는 넣지 않았어요. 데모 날짜가 "오늘" 기준이라 다시 찍으면 날짜·D-day·탐색 달이 바뀌어요.
