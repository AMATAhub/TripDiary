# Apple App Store 등록정보 초안 (iPhone 첫 출시)

작성 2026-11-29 · 마케팅 담당 · 초안이에요. 게시와 제출은 하지 않았어요.
바탕은 `docs/marketing/play-store-listing.md`(검토 끝난 안)이고, iPhone에 맞게 고쳤어요.

## 0. 먼저 알아 둘 것

- 글자 수는 공백과 줄바꿈을 포함해 손으로 센 값이에요(이 환경에는 셸이 없어서 프로그램으로 세지 못했어요). App Store Connect 입력란의 글자 수 표시로 한 번 더 확인해 주세요. 한도에 한참 여유를 뒀어요.
- iPhone 앱은 https://tripdiary-ashy.vercel.app 을 보여 주는 WebView 셸이에요(`mobile/`). 외부 계정(Apple·구글·카카오) 로그인과 동기화는 돼요.
- 구글 로그인은 앱에서 막혀 있고(`mobile/src/navigation.ts`의 `isGoogleSignIn`, `mobile/src/copy.ts`의 `google`), 스토어 문구에는 넣지 않았어요.
- iOS는 아직 사진 위치 권한을 요청하지 않아요(`mobile/src/photoPermission.tsx`는 `Platform.OS !== 'android'`면 멈춰요). 그래서 "사진 위치로 장소를 자동으로 찾아 준다"는 말은 쓰지 않았어요. 위치는 "사진에 위치가 남아 있으면"으로만 적었어요.
- 동기화가 사진 파일을 올리지 않는다는 점은 `src/data/supabase/sync.ts`에 사진 관련 코드가 없는 것으로 확인했어요(검색 결과 0건). 문구는 "동기화로 사진 파일을 서버에 올리지는 않아요"로만 썼어요.

## 1. 앱 이름 (30자 이내) / 부제 (30자 이내)

| 구분 | 안 | 문구 | 글자 수 |
| --- | --- | --- | --- |
| 앱 이름 | A | TripDiary: 여행 계획·사진 기록 | 22 |
| 앱 이름 | B | TripDiary - 여행 일정·사진 다이어리 | 25 |
| 부제 | 1 | 여행 일정과 사진을 한곳에 기록해요 | 19 |
| 부제 | 2 | 일정 계획부터 사진 기록까지 | 15 |

- 권장: 이름 A + 부제 1. 이름과 부제에 같은 낱말을 겹치지 않으려면 이름 A에는 부제 1(겹침: "여행", "사진")보다 키워드 칸을 넓게 쓰는 쪽이 낫고, 이름 B + 부제 2는 "일정", "사진"이 겹쳐요. 겹침이 신경 쓰이면 이름을 "TripDiary"만 쓰고 부제를 길게 쓰는 안도 있어요(추정: 검색 노출 효과는 확인하지 못했어요).
- 이름에 "무료", "최고", 순위 표현은 없어요. 앱 이름 확정은 `docs/brand/README.md`에서 사용자 결정으로 남아 있어요.

## 2. 프로모션 텍스트 (170자 이내)

```
여행 사진이 폴더에 쌓여만 있다면, 찍은 시각과 고른 장소로 여행 흐름을 정리해 보세요. 일정 계획, 준비물, 경비 기록까지 한곳에서 해요. Apple·구글·카카오 계정으로 로그인하면 기록을 동기화해요.
```

100자예요. 프로모션 텍스트는 심사 없이 바꿀 수 있어서, 나중에 기능이 늘면 여기만 고치면 돼요.

## 3. 설명 (4000자 이내)

아래 본문은 줄바꿈 포함 약 1,196자예요(수기 계산, 오차 몇 자 가능).

```
여행 사진은 폴더에 쌓여 있는데, 어디서 뭘 했는지 정리하려면 막막하죠. TripDiary는 사진을 찍은 시각과 내가 고른 장소로 여행의 흐름을 정리해 줘요.

[사진으로 여행 정리하기]
사진을 고르면 찍은 시각을 기준으로 하루의 흐름을 만들어요. 머문 곳은 직접 골라서 붙일 수 있고, 사진에 위치가 남아 있으면 그 정보도 함께 써요.
미리보기에서 확인하고 저장하면 그림 여행 지도에 남아요. 저장하기 전에는 아무것도 바뀌지 않아요.

[여행 전에는 가볍게 계획해요]
- 날짜와 도시를 정하고 가고 싶은 곳을 담아요.
- 빈 시간에 맞춰 추천 일정 초안을 받아요. 직접 시각을 고친 일정은 다시 추천해도 바뀌지 않아요.
- 이동시간이 추정이면 "추정"이라고, 영업시간을 확인하지 못한 곳은 "영업시간 확인 안 됨"이라고 표시해요.
- 가는 편·오는 편 항공편을 넣어 두면 일정에 고정돼요.
- 준비물 체크리스트를 만들고, 저장한 목록을 다음 여행에 불러와요.
- 교통·숙박·식사처럼 경비를 적고, 동행과 나눈 돈은 정산으로 계산해요.

[어디 갈지 고민될 때]
탐색의 여행지 탭에서 월별 추천 여행지를 볼 수 있어요. 예상 1인 경비는 추정치예요.

[여행 뒤에도]
- 홈에서 다음 여행과 오늘 일정을 한눈에 봐요.
- 캘린더, 다이어리, 통계에서 다녀온 나라와 여행한 날을 모아 봐요.
- 계획해 둔 곳과 실제로 다녀온 곳을 같은 하루 안에서 나란히 봐요.

[내 기록은 내가 가져가요]
- 기록은 이 기기에 먼저 저장돼요.
- Apple·구글·카카오 계정으로 로그인하면 클라우드 동기화를 켜서 다른 기기에서 이어 볼 수 있어요. 설정에서 언제든 끌 수 있어요.
- 동기화로 사진 파일을 서버에 올리지는 않아요.

[다른 여행자의 일정 둘러보기]
탐색의 공유 일정 탭에서 다른 사람이 공개한 일정을 볼 수 있어요. 문제가 있는 일정은 신고하고, 작성자는 차단할 수 있어요. 샘플 일정에는 "샘플" 표시가 붙어요.
내 일정은 직접 공유하기를 누르기 전에는 공개되지 않아요.

[알아 두세요]
- 앱을 처음 열 때는 인터넷 연결이 필요해요.
- 아이폰에서는 사진에 위치가 남아 있을 때만 찍은 곳을 읽을 수 있어요. 사진을 고르는 방식에 따라 위치가 빠질 수 있어요.
- 샘플 여행과 샘플 장소에는 "샘플" 표시가 붙어요. 실제 여행자의 기록이 아니에요.
- 예약, 결제, 실시간 길 안내는 하지 않아요.

다음 여행을 계획하고, 다녀온 길을 사진으로 남겨 보세요.
```

Play 안에서 뺀 것: "사진 분석은 이 기기에서" 문단(iOS에서 확인 못 함), "카메라 확인하기", JSON·ZIP 내려받기(WebView 파일 저장 미확인), "구글 로그인 안 돼요" 문장(앱 이야기로 구글을 꺼내지 않기로 해서).
추가한 것: 공유 일정 둘러보기와 신고·차단(근거 아래 §7), 아이폰 위치 안내.

## 4. 키워드 (100자 이내, 쉼표 포함, 쉼표 뒤 공백 없음)

> 확인(총괄): 아래 키워드는 84자예요. 한글은 UTF-8로 3바이트라 214바이트예요. App Store Connect 입력란이 100을 넘었다고 하면 바이트로 세는 경우라, 앞에서부터 중요한 낱말만 남겨 30자(약 90바이트) 안쪽으로 줄여요(예: `다이어리,여행일기,준비물,경비,정산,항공편,동선,일정표,여행준비,지도`).

```
다이어리,여행일기,준비물,체크리스트,경비,정산,항공편,캘린더,타임라인,여행지,해외여행,국내여행,동선,일정표,여행준비,지도,사진정리,공유일정,동행,일기장
```

84자예요(쉼표 19개 포함, 수기 계산). 앱 이름의 "TripDiary", "여행", "계획", "사진", "기록"은 반복하지 않았고, 경쟁 서비스 이름과 순위·가격 낱말도 없어요. Apple 한도는 100바이트가 아니라 글자 기준으로 안내돼 있다고 보고 셌어요. 한글을 3바이트로 세는 입력기가 나오면 "일기장,공유일정,동행,사진정리"부터 빼 주세요.

## 5. 이번 버전의 새로운 기능 (4000자 이내) — 첫 버전

```
TripDiary 첫 버전이에요.
- 사진을 고르면 찍은 시각과 고른 장소로 여행 흐름을 정리해요
- 일정 계획, 추천 일정 초안, 항공편, 준비물, 경비와 정산을 한곳에서 기록해요
- 탐색에서 월별 추천 여행지와 공유 일정을 볼 수 있어요
- Apple·구글·카카오 계정으로 로그인하면 기록을 동기화해요
```

158자예요(수기 계산). 첫 출시는 Apple이 이 칸을 보여 주지 않을 수 있어요(추정).

## 6. 카테고리

- 주 카테고리: **여행(Travel)**. 일정 계획·탐색·경비가 함께 있어서 여행이 맞아요.
- 보조 카테고리: **라이프스타일(Lifestyle)** 권장. 대안은 사진 및 비디오(Photo & Video)인데, 사진 편집 앱을 기대하고 들어오는 사용자가 생길 수 있어서 권장하지 않아요(추정).

## 7. 연령 등급 설문 답변 (App Store Connect)

설문 항목 이름은 현재 안내를 기억하는 대로 적었어요. 화면의 실제 항목명과 다르면 의미가 가까운 칸에 맞춰 주세요. 기능 근거는 코드에서 확인했어요.

| 항목 | 답 | 이유·근거 |
| --- | --- | --- |
| 폭력(만화·사실적·장시간 잔혹) | 없음 | 해당 콘텐츠 없음 |
| 성적 콘텐츠·노출 | 없음 | 앱이 만드는 콘텐츠에 없음. 사용자 공유 글은 아래 UGC 행 |
| 욕설·비속어 | 없음 | 앱 문구에 없음 |
| 공포·섬뜩함 | 없음 | 해당 없음 |
| 술·담배·약물 언급·사용 | 없음 | 해당 없음 |
| 모의 도박 / 실제 도박 / 콘테스트 | 없음 / 없음 / 없음 | 해당 기능 없음 |
| 의료·건강 정보 | 없음 | 해당 기능 없음 |
| 제한 없는 웹 접근 | 아니요 | WebView는 앱 주소(tripdiary-ashy.vercel.app)만 열고, 다른 주소는 `mobile/src/navigation.ts` 규칙에 따라 밖(시스템)으로 넘겨요. 주소창이 없어요 |
| 사용자 생성 콘텐츠 | **예** | 탐색의 "공유 일정" 탭에 다른 사용자가 공개한 일정이 모두에게 보여요(`src/features/explore/SharedTab.tsx`). 사용자가 쓴 제목과 장소가 포함돼요. "아니요"로 쓰면 심사에서 걸릴 수 있어요 |
| 메시지·채팅(사용자 간) | 아니요 | 사용자끼리 대화하는 기능은 코드에서 찾지 못했어요(추정이 아니라 검색 기준) |
| 광고 | 아니요 | 광고 코드를 확인하지 못했어요. 확정은 총괄 확인 필요 |
| 로그인·계정 | 있음(Apple·구글·카카오) | 회원탈퇴: 설정 › 계정·보안 › 회원탈퇴(`SecurityTab.tsx`) |

UGC 대응 근거(심사 가이드라인 1.2 대비): 신고(`src/features/shared/index.tsx`의 `ReportDialog`, 사유 5가지), 작성자 차단과 차단 해제(`SharedTab.tsx`, `SecurityTab.tsx`), 샘플 일정은 "샘플" 표시(AC-ID3-3). 샘플 일정은 공유할 수 없어요. 등급 결과는 Apple이 계산해요. UGC가 "예"라서 4+는 안 나올 가능성이 커요(추정).

## 8. 심사 메모 (App Review Notes)

영문(붙여 넣을 본문):

```
TripDiary is a travel planning and photo diary app for iPhone. Users plan trips (itinerary, packing list, expenses, flights), and can build a trip diary from photos using the photo capture time and places they pick. If a photo still contains location metadata, it is used as a hint.

Most features work without an account. Sign-in is optional and is only used for cloud sync and trip co-editing across devices. Sign-in uses external accounts only: Sign in with Apple, Google, or Kakao (no email/password accounts). Reviewers can use Sign in with Apple with their own Apple ID, so no demo account is needed. Sync does not upload photo files.

Account deletion: Settings > Account & Security (설정 > 계정·보안) > Delete account (회원탈퇴). 

User-generated content: Explore > Shared itineraries shows trips that other users chose to publish. Each shared trip has a Report action and an "author block" action; blocked authors are hidden, and unblocking is in Settings. Sample trips are labeled "샘플" (Sample). Contact for reports: amatacop@gmail.com (support page: https://tripdiary-ashy.vercel.app/support).

About the app shell: the app loads our web app (https://tripdiary-ashy.vercel.app) in a native container. On iOS version 1.0, the native parts are limited and we want to be transparent about it:
- Safe-area aware native shell (notch / home indicator, light and dark background)
- Offline and load-error screens with retry, and a start-error screen with restart
- External link handling: links to other sites and mailto/tel open outside the app; the web view stays on our own site
- VoiceOver announcements for loading / offline / error states
The app does not currently request photo-library location access on iOS; photos are picked through the system picker in the web view. We plan to add native photo permission handling on iOS in a later version. Android already has this.

The app needs an internet connection on first launch.
```

한국어 뜻:

- TripDiary는 iPhone용 여행 계획·사진 다이어리 앱이에요. 일정, 준비물, 경비, 항공편을 계획하고, 사진의 촬영 시각과 사용자가 고른 장소로 여행 기록을 만들어요. 사진에 위치 정보가 남아 있으면 참고로 써요.
- 대부분의 기능은 계정 없이 돼요. 로그인은 선택이고 기기 간 동기화와 같이 편집에만 써요. 로그인은 외부 계정(Apple·구글·카카오)만 써요(이메일·비밀번호 계정 없음). 심사자는 자기 Apple ID로 'Apple로 로그인'을 쓰면 돼서 데모 계정이 필요 없어요. 동기화는 사진 파일을 올리지 않아요.
- 계정 삭제: 설정 › 계정·보안 › 회원탈퇴.
- 사용자 생성 콘텐츠: 탐색의 공유 일정은 다른 사용자가 공개한 여행이에요. 신고와 작성자 차단이 있고, 차단 해제는 설정에 있어요. 샘플 여행에는 "샘플" 표시가 붙어요. 신고 문의 연락처는 amatacop@gmail.com(지원 페이지 https://tripdiary-ashy.vercel.app/support)예요.
- 앱 셸: 네이티브 컨테이너로 웹 앱을 열어요. iOS 1.0에서 네이티브 부분은 한정적이라고 솔직하게 밝혔어요. 안전 영역 셸, 오프라인·로드 오류 화면과 다시 시도, 시작 오류 화면과 다시 시작, 외부 링크 처리(다른 사이트와 mailto·tel은 앱 밖으로, 웹뷰는 우리 사이트만), VoiceOver 상태 안내예요.
- iOS는 아직 사진 위치 권한을 요청하지 않아요. 사진은 웹뷰의 시스템 선택창으로 골라요. iOS용 사진 권한 처리는 다음 버전에서 넣을 계획이라고 적었어요(계획은 총괄 확인 필요). Android에는 이미 있어요.
- 처음 실행할 때는 인터넷이 필요해요.

심사 위험(가이드라인 4.2 "최소 기능", 웹사이트를 그대로 감싼 앱): iOS 네이티브 가치가 약해서 반려될 수 있어요. 위 문단은 그 점을 숨기지 않고 쓴 거예요. 반려되면 iOS 사진 권한(`NSPhotoLibraryUsageDescription` 등)과 네이티브 사진 선택을 먼저 넣는 것이 가장 설득력 있는 보강이에요(제안).

## 9. URL 후보

| 항목 | 후보 | 상태 |
| --- | --- | --- |
| 개인정보 처리방침 URL | https://tripdiary-ashy.vercel.app/privacy | 주소는 사용자 제공. 내용은 아래 불확실 항목 1 확인 필요 |
| 마케팅 URL | https://tripdiary-ashy.vercel.app | 앱 웹 주소를 그대로 쓰면 돼요. 소개용 랜딩 페이지는 따로 없어요(추정) |
| 지원 URL | https://tripdiary-ashy.vercel.app/support | 고객 지원 화면(문의 이메일 amatacop@gmail.com, 자주 찾는 안내, 계정 삭제 안내 링크). 로그인 없이 열려요 |

## 10. 불확실한 주장·확인 필요 (총괄 확인 요청)

1. **개인정보 처리방침 내용**: Play 초안 때와 같은 문제예요. `src/features/legal/index.tsx`가 "계정·서버 없음"으로 적혀 있었어요. 이메일 로그인과 동기화가 있는 지금 상태와 맞는지 이번에는 다시 열어 보지 않았어요. 제출 전에 확인해야 해요. App Privacy(개인정보 보호 영양 성분표)도 이메일·동기화 기록 수집을 반영해야 해요.
2. **"사진 파일을 서버에 올리지 않아요"**: `sync.ts`에 사진 코드가 없다는 사실만 확인했어요. 다른 경로(예: 서버 사진 저장소 마이그레이션 `private-photos`)로 올라갈 가능성은 따로 확인하지 못했어요.
3. **iOS 사진 위치 문구**: "사진에 위치가 남아 있을 때만", "고르는 방식에 따라 위치가 빠질 수 있어요"는 iOS WebView가 사진의 GPS를 지울 수 있다는 전달받은 사실에 근거해요. 실제 iPhone에서 시험하지 못했어요.
4. **설명 문단 "사진을 고르면 찍은 시각을 기준으로 하루의 흐름을 만든다", "머문 곳은 직접 골라서 붙인다"**: Play 초안과 `PhotoFlowScreen.tsx` 단계 설명에 근거했고, iPhone에서 위치 없는 사진으로 끝까지 가는 흐름을 실행해 보지 못했어요. 장소 직접 고르기가 이 흐름에 있는지 코드를 한 번 더 봐 주세요.
5. **"내 일정은 공유하기를 누르기 전에는 공개되지 않아요"**: `SharedTab.tsx`의 "내 일정 공유하기"와 "공유 멈추기" 버튼으로 추정했어요. 게시 기능이 서버 연결에서 실제로 동작하는지는 확인하지 못했어요.
6. **사용자 생성 콘텐츠 심사(1.2)**: 신고와 차단은 있지만, 부적절한 글을 걸러내는 기능과 신고에 대한 응답 약속(24시간 안 처리 등), 공개 연락처는 2026-12-02에 채웠어요(지원 페이지 https://tripdiary-ashy.vercel.app/support, amatacop@gmail.com).
7. **광고 없음, 메시지 기능 없음**: 코드 검색 기준이에요. 설명에는 쓰지 않았어요.
8. **연령 등급 결과**: 항목명은 기억 기준이라 실제 설문과 다를 수 있어요.
9. **월별 추천 여행지 "예상 1인 경비는 추정치"**: 값의 정확성은 보증하지 않아요(`docs/research/monthly-picks.md`).
10. **"처음 열 때 인터넷이 필요해요"**: `mobile/src/copy.ts`의 offline 문구에 근거해요. 이후 오프라인 사용 범위는 확인하지 못했어요.
11. **"iOS 사진 권한은 다음 버전에서 넣을 계획"**(심사 메모): 제가 확정할 수 없는 일정이에요. 계획이 없으면 그 문장을 빼 주세요.
12. **앱 이름**: 사용자 결정이 남은 상태예요(`docs/brand/README.md`).
13. **스크린샷**: 이 문서에서는 만들지 않았어요. iPhone 실제 화면만 쓰고 샘플 데이터는 "샘플" 칩이 보이게 찍어 주세요. 스크린샷 구성은 Play 초안 §5를 그대로 쓸 수 있지만 4번(위치 안내)은 iPhone 동작을 확인한 뒤에 정하세요.
