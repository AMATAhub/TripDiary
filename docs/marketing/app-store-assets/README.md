# App Store 스크린샷 (iPhone)

작성 2026-11-29 · Google Play 세트(`../play-assets/README.md`)와 같은 8개 장면·문구로 iPhone 크기에 맞춰 다시 찍은 파일이에요. 게시와 제출은 하지 않았어요.

## 파일

| 폴더 | 크기(px) | 형식 | 앱 화면(CSS px × 배율) | App Store 칸 |
| --- | --- | --- | --- | --- |
| `iphone-6.9/` | 1320×2868 | PNG 24비트(RGB, 알파 없음) | 440×956 × 3 | iPhone 6.9형 |
| `iphone-6.5/` | 1284×2778 | PNG 24비트(RGB, 알파 없음) | 428×926 × 3 | iPhone 6.5형 |
| `scripts/capture.cjs`, `scripts/compose.cjs` | — | Node 스크립트 | 아래 "다시 만들기" | — |

두 폴더에 같은 이름으로 8장씩 있어요.

| 파일 | 보이는 화면(경로) | 얹은 문구 |
| --- | --- | --- |
| `screenshot-01-home.png` | 홈 `/` — 다음 여행 카드(파리 D-12, 일정 경로 도식, 앱이 그린 풍경 표지 "마레 지구 숙소 · 3박"), 캘린더 요약, 지역 둘러보기(생성 그림 카드) | 여행 한눈에 보기 |
| `screenshot-02-photo-map.png` | 사진 흐름의 "이렇게 다니셨어요" 미리보기 — 사진 8장 · 2일 · 6곳, 그림 여행 지도 (`/diary?trip=demo-kyoto`, "사진으로 흐름 채우기") | 사진 속 길이 지도로 |
| `screenshot-03-diary-route.png` | 저장 뒤 다이어리 "사진 동선" 1일 차 그림 지도(도착까지 다 보임) + 기록 목록 첫 두 줄 | 다녀온 길을 다이어리에 |
| `screenshot-04-location-notice.png` | 같은 흐름의 위치 정보 안내 — "사진 6장 중 5장에 위치 정보가 없어요." (`/diary?trip=demo-rome`, 저장하지 않음) | 위치가 없으면 알려드려요 |
| `screenshot-05-explore.png` | 탐색 `/explore` — "11월 추천 TOP 10" 1–3위, 점수·예상 1인 경비 | 이번 달 어디 갈까요 |
| `screenshot-06-plan.png` | 계획 `/plan?trip=demo-paris` — 1일 차 일정 4개 전부(고정 항공편, 이동 시간 "추정 · 직선거리 기준") + 2일 차 머리 | 일정은 가볍게 짜요 |
| `screenshot-07-packing-flights.png` | 떠나기 전 다이어리 `/diary?trip=demo-paris` — 가는 편·오는 편 항공편 카드, 준비물 7개 전부(4/7 챙김) | 준비물과 항공편 한 곳에 |
| `screenshot-08-expenses.png` | 여행 경비 탭 `/plan?trip=demo-paris&tab=expenses` — 쓴 돈, 예산 대비, 경비 추가·비율·정산·환율, 날짜별 경비(EUR 환산) | 경비도 나눠서 정산 |

## Play 세트와 다른 점

1. **제3자 샘플 사진을 쓰지 않았어요.** 앱에 들어 있는 장소 사진(`public/img/places/*`)은 모두 출처 표기가 필요한 외부 사진이에요(`src/platform/samplePhotoCredits.json`: 위키미디어 CC BY / CC BY-SA, IGN Licence Ouverte 등). Play 01번은 원래 홈 카드에 "루브르 박물관 · 샘플 사진"(`paris-1.jpg`, IGN)이 보였어요. 여기서는 데모 파리 여행에 앱이 원래 지원하는 생성 그림 표지(`cover: 'art:<여행 이름>'`, `src/ui/Cover.tsx`의 `CoverArt`)를 넣어서, 홈 카드가 샘플 사진 대신 그림 풍경을 보여요. 스크립트(`capture.cjs`)가 찍기 직전에 화면 안에 `/img/places/` 사진이 있는지 검사하고, 있으면 멈춰요. 8장 모두 통과했어요.
   - 다른 사진: 02–04번 사진은 Play 세트처럼 캔버스로 새로 그린 그림이에요. 01번 지역 둘러보기 카드는 생성 그림이에요. 계정 기본 사진 `public/img/kyoto-a.webp`·`kyoto-b.webp`는 저장소 보유 사진(`docs/AGENT_GUIDE.md`)이고 이 세트에는 보이지 않아요.
2. **문구는 Play와 같아요.** 04번 "위치가 없으면 알려드려요"는 위치가 없을 때 알려 준다는 뜻이라 GPS로 장소를 자동으로 찾아 준다고 말하지 않아요. 앱 화면 속 안내 문장("휴대폰의 사진 고르는 창이 위치를 빼고 넘겼을 수 있어요")도 그대로예요.
3. **화면이 길어서 더 많이 보여요.** Play에서 잘렸던 것 중 07번 가는 편 카드와 준비물 7개, 06번 1일 차 일정 4개, 03번 1일 차 지도 전체가 한 장에 들어가요. 07번은 Play(오는 편 기준)와 달리 가는 편 머리글 기준으로 스크롤했어요.
4. **문구 띠 크기:** Play(360×640)의 띠·글자·모서리 값을 화면 너비 비율(440/360, 428/360)로 키웠어요. 띠 높이는 140×비율, 앱 화면은 그 아래부터 하단 여백 30×비율까지 채워요(원래 비율 유지, 자르거나 덧칠하지 않음). 색·글꼴(Pretendard)은 같아요.

## 확인할 것

- **iPhone 앱이 아니라 웹 화면이에요.** iOS 상태 막대·홈 인디케이터가 없고, 06번에는 웹 문구 "칸에 마우스를 올리거나 누르면 일정이 보여요"가 보여요. 제출 전 iOS 빌드 화면과 다른 곳이 없는지 확인해 주세요. App Store 심사 지침은 스크린샷이 실제 앱 사용 모습이어야 해요.
- **04번 지도에 "트레비 분수"가 보여요.** 위치가 있는 사진 1장에 앱이 장소 이름을 붙인 결과예요. 문구는 자동 장소 찾기를 말하지 않지만, iOS 앱에서 사진 위치를 읽지 못하는 경우가 있다면 이 그림도 실제와 다를 수 있어요. 02·03번(사진 위치로 그린 지도, "사진 속 길이 지도로")도 같은 기능에 기대요. iOS 사진 선택기가 위치를 넘겨 주는지 실제 기기에서 확인해 주세요.
- Play README의 나머지 주의 사항(탐색 순위는 촬영 달 기준, 아이콘·로고 확정 전, 데모 동행 이름은 가상, 데모 여행에 "샘플" 칩 없음)은 이 세트에도 똑같이 해당돼요.

## 다시 만들기

저장소 루트에서:

```bash
npm run build
npx vite preview --port 4310 --strictPort &   # 끝나면 서버를 꺼 주세요
mkdir -p /tmp/ios-shots && cd /tmp/ios-shots
A=/path/to/TripDiary/docs/marketing/app-store-assets
VW=440 VH=956 OUT=shots-69 node $A/scripts/capture.cjs     # 앱 화면 원본(raw-*.png)
VW=428 VH=926 OUT=shots-65 node $A/scripts/capture.cjs
node $A/scripts/compose.cjs shots-69 $A/iphone-6.9 440 956
node $A/scripts/compose.cjs shots-65 $A/iphone-6.5 428 926
```

`capture.cjs`는 Play 스크립트(`../play-assets/scripts/lib.cjs`·`mutate.cjs`·`photos.cjs`)를 그대로 불러 쓰고, 화면 크기와 파리 여행 표지만 바꿔요. 장면 이름(`home plan packing expenses explore notice flow`)을 넘기면 그 화면만 다시 찍어요. 데모 날짜가 "오늘" 기준이라 다시 찍으면 날짜·D-day·탐색 달이 바뀌어요. 원본은 작업 폴더에만 남고 저장소에는 넣지 않았어요.
