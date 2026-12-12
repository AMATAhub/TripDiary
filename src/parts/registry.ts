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
  { id: 'home.calendar', screen: '홈', name: '캘린더 카드', classic: '기간 타임라인·날짜별 보기(좁은 화면에선 접힘)', tripi: '늘 펼친 작은 달력과 다가오는 여행 줄 목록' },
  { id: 'plan.summary', screen: '여행 계획', name: '여행 머리말', classic: '작은 사진과 여행 정보 칩 한 줄', tripi: '한 줄 머리말(사진·이름·D-day·버튼)과 숫자 요약(일정·이동 합계·예산·현지 시각)' },
  { id: 'diary.shelf', screen: '다이어리', name: '다이어리 책장', classic: '떠나기 전 → 다녀온 여행, 같은 크기 표지', tripi: '숫자 요약, 다녀온 여행 먼저·가장 최근 여행은 넓게' },
  { id: 'trips.list', screen: '내 여행', name: '여행 목록', classic: '곧 떠나는 여행 배너·분류 칩·버튼 카드', tripi: '전환 버튼·사진 카드(⋯ 메뉴), 좁은 화면은 둘째부터 한 줄과 준비 막대' },
  { id: 'calendar.head', screen: '캘린더', name: '캘린더 위쪽', classic: '없음', tripi: '숫자 요약(이번 달 여행·올해 여행·다음 여행 D-day)' },
  { id: 'calendar.day', screen: '캘린더', name: '고른 날짜 칸', classic: '여행 카드·일정·방문 기록 목록과 분홍 "새 여행" 버튼', tripi: '날짜·몇 일 차 머리말과 "일정 보기", 시각·장소 사진 줄(폰은 달력 아래 시트처럼)' },
  { id: 'explore.head', screen: '탐색', name: '탐색 위쪽', classic: '없음(바로 목록)', tripi: '이번 달 추천 도시 사진 표지' },
  { id: 'explore.pick', screen: '탐색', name: '추천 여행지 카드', classic: '순위·점수 막대·태그 칩·버튼 두 개', tripi: '사진 위 순위·점수·도시, 아래 한 줄 이유·예산과 "여행 만들기"' },
  { id: 'stats.head', screen: '통계', name: '통계 위쪽', classic: '숫자 여섯 개 표', tripi: '큰 숫자 세 칸 두 줄' },
  { id: 'settings.nav', screen: '설정', name: '설정 메뉴', classic: '위쪽 가로 탭', tripi: '넓은 화면은 왼쪽 세로 메뉴(지금 보는 곳이 늘 보여요), 폰은 가로 탭' },
  { id: 'settings.head', screen: '설정', name: '설정 위쪽', classic: '없음', tripi: '저장 위치·테마·글자 크기·디자인 상태 알약' },
  { id: 'profile.head', screen: '프로필', name: '프로필 위쪽', classic: '없음(프로필 카드만)', tripi: '사진 표지 위 이름과 숫자 요약' },
  { id: 'profile.body', screen: '프로필', name: '프로필 본문', classic: '이름 입력 칸과 사진이 바로 보이는 카드', tripi: '"이름·사진 바꾸기" 버튼 뒤로 접고, 옆에 최근 여행·바로가기(다이어리·통계·백업)' },
  { id: 'notifications.head', screen: '알림', name: '알림 위쪽', classic: '없음', tripi: '숫자 요약(안 읽은 알림·전체·알림 상태)' },
  { id: 'notifications.off', screen: '알림', name: '알림이 꺼져 있을 때', classic: '빈 상자와 "알림 설정 열기"', tripi: '켜면 오는 알림 예시 세 개(내 여행 이름)와 "알림 켜기" 하나' },
  { id: 'auth.head', screen: '로그인', name: '로그인 위쪽', classic: '없음', tripi: '로그인하면 좋은 점 세 가지' },
  { id: 'editor.head', screen: '새 여행', name: '새 여행 위쪽', classic: '없음', tripi: '단계 막대(어디로 · 언제 · 이름)' },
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
  { id: 'home.firstDay', screen: '홈', name: '첫날 일정 미리 보기', description: '다음 여행 카드 아래에 첫날 일정 3개를 보여요(새 디자인일 때).', defaultOn: true },
  { id: 'plan.onePink', screen: '여행 계획', name: '분홍 버튼 하나만', description: '일정이 있으면 "다시 추천"을 흰 버튼으로 바꿔 분홍 버튼을 "변경 저장" 하나만 둬요.', defaultOn: true },
  { id: 'diary.summary', screen: '다이어리', name: '다이어리 숫자 요약', description: '책장 위에 다녀온 여행·사진·감상·떠나기 전 수를 보여요(새 디자인일 때).', defaultOn: true },
  { id: 'diary.tabs', screen: '다이어리', name: '다녀온·떠나기 전 전환', description: '두 칸을 한 번에 하나씩 보여 주는 전환 버튼을 둬요(새 디자인일 때).', defaultOn: true },
  { id: 'diary.memories', screen: '다이어리', name: '큰 표지 안 감상·사진 줄', description: '가장 최근 다녀온 여행 표지에 마지막 감상 한 줄과 사진 4장을 보여요(새 디자인일 때).', defaultOn: true },
  { id: 'plan.rowPhotos', screen: '여행 계획', name: '장소 사진 시간표', description: '일정 줄에 큰 시각·장소 사진·종류와 머무는 시간을 보여 주고, 폰에서도 사이에 이동 시간을 적어요.', defaultOn: true },
  { id: 'editor.popular', screen: '새 여행', name: '인기 도시 사진 칸', description: '나라·도시 입력 아래에 이 달 가기 좋은 도시 6곳을 사진으로 보여 주고, 누르면 여행지에 넣어요(새 디자인일 때).', defaultOn: true },
  { id: 'editor.stickyBar', screen: '새 여행', name: '아래 고정 만들기 줄', description: '여행 이름·기간 미리 보기와 "여행 만들기" 버튼을 화면 아래에 붙여 둬요(새 디자인일 때).', defaultOn: true },
  { id: 'calendar.monthTrips', screen: '캘린더', name: '이 달 여행 목록', description: '날짜 칸 아래에 보고 있는 달에 걸친 여행을 작은 사진·D-day 줄로 보여요(고른 날짜 칸이 새 디자인일 때).', defaultOn: true },
  { id: 'stats.plannedYears', screen: '통계', name: '해마다 계획한 날', description: '연도별 여행 일수에 아직 오지 않은 여행 날을 연두 막대로 함께 쌓아요(통계 위쪽이 새 디자인일 때).', defaultOn: true },
  { id: 'settings.quietButtons', screen: '설정', name: '권한 요청은 흰 버튼', description: '권한 탭의 "허용 요청"·"사진 고르러 가기"를 흰 버튼으로 바꿔 분홍은 꼭 할 일에만 써요(설정 메뉴가 새 디자인일 때).', defaultOn: true },
  { id: 'plan.addFab', screen: '여행 계획', name: '떠 있는 "일정 추가" 버튼', description: '날짜별 일정에서 오른쪽 아래 분홍 버튼으로 바로 장소를 찾아 넣어요. 켜면 다른 버튼은 흰색이 돼요.', defaultOn: true },
] as const satisfies readonly FeatureFlagInfo[];

export type FeatureFlagId = (typeof FEATURE_FLAGS)[number]['id'];

/** 새 조각의 처음 값: 새 디자인 */
export const DEFAULT_SKIN: Skin = 'tripi';
