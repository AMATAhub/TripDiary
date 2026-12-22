/**
 * 갈아 끼우는 화면 조각(파츠)과 켜고 끄는 기능(플래그) 목록 — 한 곳에서만 정해요.
 *
 * - 파츠: 같은 자리에 "옛 디자인(classic)"과 "새 디자인(tripi)" 두 벌을 두고 고를 수 있어요.
 *   새 조각을 만들 때: ① 여기에 한 줄 ② 화면에서 skinned('id', { classic, tripi })로 감싸기 (docs/design/parts.md)
 * - 플래그: 새 UI에서 더한 작은 기능을 따로 켜고 끌 수 있어요. 화면에서 useFlag('id')로 읽어요.
 *
 * 고른 값은 이 기기(localStorage)에만 저장돼요. 서버·데이터 모양은 바꾸지 않아요.
 * 이 파일은 아무것도 import하지 않아요(테스트·설정 화면·문서가 같이 읽어요).
 */

export type Skin = 'classic' | 'tripi';

export const SKINS: readonly Skin[] = ['tripi', 'classic'];

export const SKIN_LABEL: Record<Skin, string> = { tripi: '새 디자인', classic: '옛 디자인' };

export interface UiPartInfo {
  id: string;
  /** 어느 화면인지 (설정 화면에서 묶어 보여요) */
  screen: string;
  /** 조각 이름 */
  name: string;
  /** 두 디자인이 어떻게 다른지 한 줄씩 */
  classic: string;
  tripi: string;
}

export const UI_PARTS = [
  { id: 'home.next', screen: '홈', name: '다음 여행 카드', classic: '경로 도식·사진 두 칸과 장소 칩', tripi: '사진 표지 위 D-day·숫자 요약, 아래 첫날 일정' },
  { id: 'home.calendar', screen: '홈', name: '캘린더 카드', classic: '기간 타임라인·날짜별 보기(좁은 화면에선 접힘)', tripi: '늘 펼친 작은 달력(기간 보기로 바꾸면 사진 붙은 여행 칩)과 다가오는 여행 줄 목록' },
  { id: 'plan.summary', screen: '여행 계획', name: '여행 머리말', classic: '작은 사진과 여행 정보 칩 한 줄', tripi: '한 줄 머리말(사진·이름·D-day·버튼)과 숫자 요약(일정·이동 합계·예산·현지 시각)' },
  { id: 'diary.shelf', screen: '다이어리', name: '다이어리 책장', classic: '떠나기 전 → 다녀온 여행, 같은 크기 표지', tripi: '다녀온 여행 먼저·가장 최근 여행은 큰 사진 표지, 머리말에 검색과 기록하기 버튼 하나' },
  { id: 'trips.list', screen: '내 여행', name: '여행 목록', classic: '곧 떠나는 여행 배너·분류 칩·버튼 카드', tripi: '제목·전환 버튼·검색 한 줄 머리말, 사진 카드(⋯ 메뉴·기간·일정·준비, 아래 상태 한 줄), 좁은 화면은 둘째부터 한 줄과 준비 막대' },
  { id: 'calendar.head', screen: '캘린더', name: '캘린더 위쪽', classic: '달 이동·여행 고르기가 달력 카드 안에', tripi: '제목 줄에 달 이동·오늘·여행 고르기' },
  { id: 'calendar.day', screen: '캘린더', name: '고른 날짜 칸', classic: '여행 카드·일정·방문 기록 목록과 분홍 "새 여행" 버튼', tripi: '날짜·몇 일 차 머리말과 "일정 보기", 시각·장소 사진 줄(폰은 달력 아래 시트처럼)' },
  { id: 'explore.pick', screen: '탐색', name: '추천 여행지 카드', classic: '순위·점수 막대·태그 칩·버튼 두 개', tripi: '사진 위 순위·점수·도시, 아래 한 줄 이유·예산과 "여행 만들기"' },
  { id: 'explore.filters', screen: '탐색', name: '여행지 거르기', classic: '탭 옆 카테고리·추천일 수 메뉴, 위 카드에 검색·달 칩', tripi: '제목 줄에 탭·검색, 왼쪽 칸에 언제·분위기·기간 칩(폰은 위에 가로로 미는 칩 줄)' },
  { id: 'stats.head', screen: '통계', name: '통계 위쪽', classic: '숫자 여섯 개 표', tripi: '카드 상자 없이 큰 숫자 칸(통계 본문이 새 디자인이면 여행한 날·다녀온 나라·담은 장소 세 칸, 아니면 여섯 칸)' },
  { id: 'stats.body', screen: '통계', name: '통계 본문', classic: '지도 카드 안 나라 목록, 연도별 막대 위 숫자', tripi: '제목 옆 "전체 ▾" 해 고르기, 다녀온 나라 지도(지도 크게·다녀옴/계획 범례), 해마다 여행한 날 막대(아래 해·N일), 나라별 국기 목록' },
  { id: 'settings.nav', screen: '설정', name: '설정 메뉴', classic: '위쪽 가로 탭', tripi: '넓은 화면은 왼쪽 세로 메뉴(지금 보는 곳이 늘 보여요), 폰은 가로 탭. 권한은 상태 알약이 붙은 한 줄 목록(눌러 펼침), 사진 연결 기준은 막대' },
  { id: 'profile.head', screen: '프로필', name: '프로필 위쪽', classic: '없음(프로필 카드만)', tripi: '여행 사진 배너와 동그란 내 사진, 손글씨 이름, 아래 숫자 세 칸' },
  { id: 'profile.body', screen: '프로필', name: '프로필 본문', classic: '이름 입력 칸과 사진이 바로 보이는 카드', tripi: '"이름·사진 바꾸기" 버튼 뒤로 접고, 로그인 전이면 "이 기기에만 저장돼요"와 로그인, 옆에 최근 여행·바로가기(다이어리·통계·백업)' },
  { id: 'notifications.off', screen: '알림', name: '알림이 꺼져 있을 때', classic: '빈 상자와 "알림 설정 열기"', tripi: '켜면 오는 알림 예시 세 개(내 여행 이름)와 "알림 켜기" 하나' },
  { id: 'auth.head', screen: '로그인', name: '로그인 위쪽', classic: '없음', tripi: '로그인하면 좋은 점 세 가지' },
  { id: 'editor.head', screen: '새 여행', name: '새 여행 위쪽', classic: '제목·안내 한 줄', tripi: '뒤로·제목·얇은 단계 막대 한 줄, 단계별 카드(넓은 화면은 오른쪽에 미리보기·만들기 버튼)' },
] as const satisfies readonly UiPartInfo[];

export type UiPartId = (typeof UI_PARTS)[number]['id'];

export interface FeatureFlagInfo {
  id: string;
  screen: string;
  name: string;
  description: string;
  /** 처음 값 */
  defaultOn: boolean;
}

export const FEATURE_FLAGS = [
  { id: 'home.accountDesktopOnly', screen: '홈', name: '내 계정 띠는 넓은 화면에서만', description: '폰 홈에서는 맨 위 "여행자 · N일 여행" 띠를 빼서 다음 여행이 첫 화면을 차지해요. 프로필은 위쪽 사람 버튼으로 가요.', defaultOn: true },
  { id: 'home.firstDay', screen: '홈', name: '첫날 일정 미리 보기', description: '다음 여행 카드 아래에 첫날 일정 3개를 보여요(새 디자인일 때).', defaultOn: true },
  { id: 'home.compactPhone', screen: '홈', name: '폰 홈을 두 화면 안에', description: '폰 홈의 첫날 일정을 한 줄씩 보여 주고 지역·지도 카드 높이를 조금 줄여요. 달·장소 넘기기 버튼은 더 커져요(다음 여행·캘린더 카드가 새 디자인일 때).', defaultOn: true },
  { id: 'plan.onePink', screen: '여행 계획', name: '분홍 버튼 하나만', description: '일정이 있으면 "다시 추천"을 흰 버튼으로 바꿔 분홍 버튼을 "변경 저장" 하나만 둬요.', defaultOn: true },
  { id: 'trips.nextBanner', screen: '내 여행', name: '맨 위 여행 중·곧 떠나는 여행', description: '새 디자인 내 여행 맨 위에 한 칸: 여행 중인 여행이 먼저, 없으면 가장 가까운 예정 여행. 이 칸의 버튼이 화면의 분홍 하나예요.', defaultOn: true },
  { id: 'trips.newFab', screen: '내 여행', name: '폰에서 떠 있는 "+ 새 여행"', description: '폰 내 여행 목록 오른쪽 아래에 분홍 "+ 새 여행" 버튼을 띄워요. 켜지면 이 버튼이 화면의 분홍 하나라 맨 위 칸 버튼은 흰색이 돼요(새 디자인일 때).', defaultOn: true },
  { id: 'diary.scrapbook', screen: '다이어리', name: '다꾸 다이어리', description: '다이어리 첫 화면을 스티커와 테이프로 꾸민 책 한 권과 책장으로 보여요. 표지·속지·스티커를 직접 꾸밀 수 있어요. 끄면 큰 사진 표지와 지난 여행 카드로 보여요(꾸민 내용은 지워지지 않아요. 새 디자인이고 다녀온 여행만이 켜져 있을 때).', defaultOn: true },
  { id: 'diary.routeTab', screen: '다이어리', name: '폰에서 사진 동선 탭', description: '폰에서는 "사진 동선"을 아래쪽 칸 대신 하루 기록·사진 앨범·지도 옆 탭으로 보여요. 넓은 화면은 그대로 오른쪽 칸이에요.', defaultOn: true },
  { id: 'diary.pastOnly', screen: '다이어리', name: '다녀온 여행만', description: '다이어리에는 다녀온 여행만 두고, 떠나기 전 여행은 내 여행으로 가는 링크 하나로 알려요(새 디자인일 때).', defaultOn: true },
  { id: 'diary.tabs', screen: '다이어리', name: '다녀온·떠나기 전 전환', description: '두 칸을 한 번에 하나씩 보여 주는 전환 버튼을 둬요(새 디자인이고 다녀온 여행만이 꺼져 있을 때).', defaultOn: true },
  { id: 'diary.memories', screen: '다이어리', name: '큰 표지 아래 감상·사진 줄', description: '가장 최근 다녀온 여행 표지 아래에 마지막 감상 글·사진 줄·이어 쓰기를 보여요(새 디자인일 때).', defaultOn: true },
  { id: 'diary.tripCard', screen: '다이어리', name: '여행 카드 만들기', description: '다녀온 여행 다이어리에 "여행 카드 만들기"를 둬요. 동선·사진·숫자 중 하나를 골라 세로 이미지 한 장을 이 기기 안에서 만들어요. 숙소와 공유에서 뺀 장소는 넣지 않아요(다이어리 책장이 새 디자인일 때).', defaultOn: true },
  { id: 'plan.rowPhotos', screen: '여행 계획', name: '장소 사진 시간표', description: '일정 줄에 큰 시각·장소 사진·종류와 머무는 시간을 보여 주고, 폰에서도 사이에 이동 시간을 적어요.', defaultOn: true },
  { id: 'editor.popular', screen: '새 여행', name: '인기 도시 사진 칸', description: '나라·도시 입력 아래에 이 달 가기 좋은 도시 6곳을 사진으로 보여 주고, 누르면 여행지에 넣어요(새 디자인일 때).', defaultOn: true },
  { id: 'editor.flagChips', screen: '새 여행', name: '돋보기 칸과 국기 칩', description: '"어디로 가요?"를 돋보기 검색 칸 하나로 줄이고, 고른 곳은 칸 안에 "🇫🇷 파리" 칩으로 보여요. 인기 도시 카드와 추천 목록에도 국기를 붙여요(새 디자인일 때).', defaultOn: true },
  { id: 'editor.leaveGuard', screen: '새 여행', name: '폰에서 뒤로가기 두 번', description: '폰에서 새 여행을 쓰는 동안에는 첫 뒤로가기(휴대폰 뒤로·위쪽 ‹)에 "저장하지 않고 나갈까요?" 창을 띄우고, 한 번 더 뒤로 가거나 "나가기"를 눌러야 나가요. 쓰던 내용이 없으면 바로 나가요.', defaultOn: true },
  { id: 'editor.stickyBar', screen: '새 여행', name: '아래 고정 만들기 줄', description: '여행 이름·기간 미리 보기와 "여행 만들기" 버튼을 화면 아래에 붙여 둬요(새 디자인, 1024px 미만일 때. 넓은 화면은 오른쪽 칸의 버튼을 써요).', defaultOn: true },
  { id: 'calendar.monthTrips', screen: '캘린더', name: '이 달 여행 목록', description: '날짜 칸 아래에 보고 있는 달에 걸친 여행을 작은 사진·D-day 줄로 보여요(고른 날짜 칸이 새 디자인일 때).', defaultOn: true },
  { id: 'stats.plannedYears', screen: '통계', name: '해마다 계획한 날', description: '연도별 여행 일수에 아직 오지 않은 여행 날을 연두 막대로 함께 쌓아요(통계 위쪽이 새 디자인일 때).', defaultOn: true },
  { id: 'settings.list', screen: '설정', name: '폰 설정은 묶음 목록', description: '폰·태블릿 설정 첫 화면을 권한·화면·기록·계정·더 보기 묶음 목록으로 보여 주고, 줄을 누르면 그 설정만 열어요(설정 메뉴가 새 디자인일 때. 넓은 화면은 왼쪽 세로 메뉴).', defaultOn: true },
  { id: 'settings.notifPreview', screen: '설정', name: '알림 설정에 꺼짐 미리 보기', description: '여행 알림이 꺼져 있으면 설정 › 알림 설정에도 알림 화면과 같은 예시 카드와 "알림 켜기"를 보여요(알림 꺼짐 조각이 새 디자인일 때).', defaultOn: true },
  { id: 'settings.overview', screen: '설정', name: '넓은 화면 설정 한눈에', description: '넓은 화면에서 설정을 열면 권한 아래에 테마·글자 크기·백업·로그인 같은 다른 설정의 지금 값을 보여 주고 바로 가게 해요(설정 메뉴가 새 디자인일 때).', defaultOn: true },
  { id: 'settings.quietButtons', screen: '설정', name: '권한 요청은 흰 버튼', description: '권한 탭의 "허용 요청"·"사진 고르러 가기"를 흰 버튼으로 바꿔 분홍은 꼭 할 일에만 써요(설정 메뉴가 새 디자인일 때).', defaultOn: true },
  { id: 'settings.rowAction', screen: '설정', name: '권한 버튼을 줄에 바로', description: '아직 묻지 않은 권한은 줄을 펼치지 않아도 "허용 요청"을, 사진은 "고르러 가기"를 바로 누를 수 있어요. 순서는 위치·알림·사진(설정 메뉴가 새 디자인일 때).', defaultOn: true },
  { id: 'trip.cityCover', screen: '공통', name: '사진 없는 여행은 도시 사진', description: '고른 표지도 내 사진도 없는 여행은 그림 대신 여행지 사진을 보여요. 큰 카드에는 "샘플 사진"이라고 적고, 여행 기록에는 저장하지 않아요. 다이어리에는 쓰지 않아요(새 디자인일 때).', defaultOn: true },
  { id: 'account.guestLogin', screen: '공통', name: '게스트 계정 메뉴에 로그인', description: '로그인 전(게스트) 계정 메뉴의 "프로필" 자리를 "로그인"으로 바꿔요. 프로필은 로그인 뒤 메뉴와 설정에서 열어요.', defaultOn: true },
  { id: 'shell.onePink', screen: '공통', name: '머리 막대 분홍은 홈에서만', description: '위쪽 "새 여행 계획" 버튼을 홈에서만 분홍으로 두고, 다른 화면에서는 흰 버튼으로 바꿔 화면마다 분홍 버튼이 하나가 되게 해요.', defaultOn: true },
  { id: 'shell.offline', screen: '공통', name: '인터넷 없이 열기', description: '한 번 연 뒤에는 인터넷이 없어도 앱이 열려 일정·메모·경비·준비물을 봐요. 끄면 담아 둔 화면 파일만 지우고 여행 기록은 그대로예요. 스토어 앱에서는 아직 쓰지 않아요(다음 여행 카드가 새 디자인일 때).', defaultOn: true },
  { id: 'plan.addFab', screen: '여행 계획', name: '떠 있는 "일정 추가" 버튼', description: '날짜별 일정에서 오른쪽 아래 분홍 버튼으로 바로 장소를 찾아 넣어요. 켜면 다른 버튼은 흰색이 돼요.', defaultOn: true },
  { id: 'plan.compactPhone', screen: '여행 계획', name: '폰에서 일정이 첫 화면에', description: '폰에서는 여행 머리말·숫자·정보를 한 줄씩으로 줄이고, 여행 뼈대는 눌러 펴는 버튼으로, 다시 추천·접기는 날짜 아래 한 줄로 모아 첫 일정이 첫 화면에 보여요(여행 머리말이 새 디자인일 때).', defaultOn: true },
  { id: 'plan.quickAdd', screen: '여행 계획', name: '담은 장소 바로 넣기', description: '"일정 추가"와 빈 날의 "장소 넣기"가 탭을 옮기지 않고 담은 장소 창을 열어요. 한 번 누르면 그날 빈 시간에 들어가고, 새 장소는 창 아래 "새 장소 찾기"로 가요(여행 머리말이 새 디자인일 때).', defaultOn: true },
  { id: 'plan.justAdded', screen: '여행 계획', name: '방금 담은 장소 바로 넣기', description: '일정 만들기에서 장소를 새로 담으면 화면을 옮기지 않고 검색칸 바로 아래에 "일정에 넣기"를 보여요(여행 머리말이 새 디자인일 때).', defaultOn: true },
  { id: 'plan.insertBetween', screen: '여행 계획', name: '일정 사이에 넣기', description: '일정과 일정 사이에 "넣기" 버튼을 둬요. 그 자리에 들어가고, 뒤 일정이 얼마나 밀리는지 장소마다 먼저 보여 줘요(여행 머리말이 새 디자인일 때).', defaultOn: true },
  { id: 'plan.timeNudge', screen: '여행 계획', name: '머무는 시간 30분씩', description: '일정 팝업에 "30분 줄이기·늘리기" 버튼을 두고, 누르면 뒤 일정이 어떻게 되는지 알려 줘요(여행 머리말이 새 디자인일 때).', defaultOn: true },
  { id: 'plan.travelModes', screen: '여행 계획', name: '걸어서·대중교통·차로 몇 분', description: '일정 팝업에서 앞 일정부터 걸어서·대중교통·차로 걸리는 시간을 직선거리로 어림해 보여 주고, 누르면 이동 시간에 넣어요. 실제 노선은 구글 지도 길찾기로 열어요(여행 머리말이 새 디자인일 때).', defaultOn: true },
  { id: 'plan.savedPanel', screen: '여행 계획', name: '넓은 화면 담은 장소 칸', description: '넓은 화면 날짜별 일정 오른쪽의 "아직 일정에 없는 곳"을 담은 장소 전체 칸으로 넓혀, 보고 있는 날에 바로 넣어요(여행 머리말이 새 디자인일 때).', defaultOn: true },
] as const satisfies readonly FeatureFlagInfo[];

export type FeatureFlagId = (typeof FEATURE_FLAGS)[number]['id'];

/** 새 조각의 처음 값: 새 디자인 */
export const DEFAULT_SKIN: Skin = 'tripi';
