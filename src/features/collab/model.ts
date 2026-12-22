/**
 * 같이 편집 화면 문구·판단 (순수 함수, React 없음). docs/design/collab.md.
 */
import { MAX_TRIP_MEMBERS } from '@/domain/collab';

export { MAX_TRIP_MEMBERS };

/** 칸 경로의 첫 마디 → 영역 이름 (7-2 표의 "영역") */
const AREA_LABEL: Record<string, string> = {
  trip: '여행 정보',
  places: '장소',
  schedule: '일정',
  visits: '방문 기록',
  notes: '감상',
  expenses: '경비',
  packing: '준비물',
};

/** 편집 중인 칸 경로 → 영역 이름. 모르는 경로·없음이면 null */
export function areaOf(field: string | null | undefined): string | null {
  if (!field) return null;
  return AREA_LABEL[field.split('.')[0] ?? ''] ?? null;
}

/** 멤버 줄·title의 지금 상태: "지금 편집 중 · 일정" / "지금 보는 중" */
export function presenceText(field: string | null): string {
  const area = areaOf(field);
  return area ? `지금 편집 중 · ${area}` : '지금 보는 중';
}

/** "함께 편집" 버튼 글자 (2-1) */
export function collabButtonText(shared: boolean, memberCount: number): string {
  return shared && memberCount > 1 ? `함께 편집 · ${memberCount}명` : '함께 편집';
}

/** "함께 편집" 버튼의 화면 낭독기 이름 (2-1): "함께 편집, 멤버 3명, 지금 2명이 보는 중" */
export function collabButtonLabel(shared: boolean, memberCount: number, viewing: number): string {
  const parts = ['함께 편집'];
  if (shared && memberCount > 1) parts.push(`멤버 ${memberCount}명`);
  if (viewing > 0) parts.push(`지금 ${viewing}명이 보는 중`);
  return parts.join(', ');
}

/** 버튼 title: "민지 · 일정 편집 중 / 준호 · 보는 중" */
export function presenceTitle(others: readonly { nickname: string; field: string | null }[]): string {
  return others
    .map((peer) => {
      const area = areaOf(peer.field);
      return `${peer.nickname} · ${area ? `${area} 편집 중` : '보는 중'}`;
    })
    .join(' / ');
}

/** 사람 점: 보여 줄 수(390px은 2, 그 밖 3)와 마지막 원의 "+k" */
export function dotsOf<T>(others: readonly T[], max: number): { shown: T[]; extra: number } {
  if (others.length <= max) return { shown: [...others], extra: 0 };
  return { shown: others.slice(0, max), extra: others.length - max + 1 };
}

/** 사람 점 안 글자: 닉네임 첫 글자 */
export function initialOf(nickname: string): string {
  return Array.from(nickname.trim())[0] ?? '?';
}

// ───────────── 충돌 문구 (8-1) ─────────────

export interface ConflictWording {
  /** "내 값" / "이 기기" */
  localLabel: string;
  /** "민지의 값" / "다른 기기의 값" / "멤버의 값" / "클라우드" */
  remoteLabel: string;
  localButton: string;
  remoteButton: string;
  shared: boolean;
}

/**
 * 충돌 줄의 위·아래 이름과 버튼 글자.
 * @param shared 같이 쓰는 여행인지
 * @param remoteBy 서버 쪽 값을 고친 사람 id (없으면 모름)
 * @param me 내 계정 id
 * @param nicknameOf 멤버 id → 닉네임 (모르면 null)
 */
export function conflictWording(shared: boolean, remoteBy: string | undefined, me: string | null, nicknameOf: (userId: string) => string | null): ConflictWording {
  if (!shared) return { localLabel: '이 기기', remoteLabel: '클라우드', localButton: '이 기기 내용', remoteButton: '클라우드 내용', shared: false };
  const by = remoteBy?.toLowerCase();
  if (by && me && by === me.toLowerCase()) return { localLabel: '내 값', remoteLabel: '다른 기기의 값', localButton: '내 값 남기기', remoteButton: '다른 기기 값 남기기', shared: true };
  const name = by ? nicknameOf(by) : null;
  if (name) return { localLabel: '내 값', remoteLabel: `${name}의 값`, localButton: '내 값 남기기', remoteButton: `${name}의 값 남기기`, shared: true };
  return { localLabel: '내 값', remoteLabel: '멤버의 값', localButton: '내 값 남기기', remoteButton: '멤버 값 남기기', shared: true };
}

// ───────────── 회원탈퇴 경고 (11장) ─────────────

/** 탈퇴 확인 창 맨 위 줄들. ownedKnown이 false면 숫자 없는 문구 */
export function deleteWarningLines(owned: number, joined: number, ownedKnown: boolean): { owned: string | null; joined: string | null } {
  const ownedLine = !ownedKnown
    ? '내가 만든 같이 쓰는 여행이 있으면 멤버에게서도 사라져요. 멤버 기기에는 각자 사본이 남아요.'
    : owned >= 1
      ? `같이 쓰는 여행 ${owned}개 — 멤버에게서도 사라져요. 멤버 기기에는 각자 사본이 남아요.`
      : null;
  const joinedLine = joined >= 1 ? `참여한 같이 쓰는 여행 ${joined}개에서 빠져요. 이 기기에는 사본으로 남아요.` : null;
  return { owned: ownedLine, joined: joinedLine };
}

// ───────────── 문구 모음 ─────────────

export const COLLAB_COPY = {
  realtimeOff: '실시간 연결이 끊겼어요. 20초마다 새 내용을 받아요. 고친 내용은 이 기기에 저장돼 있어요.',
  photoNote:
    "사진은 멤버와 나누지 않아요. 넣은 사람만 볼 수 있어요. 친구가 찍은 사진은 구글 포토·구글 드라이브·카카오톡으로 원본을 받은 뒤 '사진으로 흐름 채우기'로 넣어 주세요. 메신저로 받을 때는 '원본'으로 보내 달라고 해 주세요. 줄인 사진은 촬영 시각·위치가 빠질 수 있어요.",
  photoLine: "사진은 넣은 사람만 볼 수 있어요. 친구 사진은 원본으로 받아 '사진으로 흐름 채우기'로 넣어요.",
  full: `${MAX_TRIP_MEMBERS}명이 다 찼어요. 멤버를 빼면 다시 초대할 수 있어요.`,
  linkIntro: '링크를 받은 사람은 로그인하면 편집자로 참여해요. 믿는 사람에게만 보내 주세요.',
  linkOtherDevice: '이 링크는 다른 기기에서 만들었어요. 링크 주소는 만든 기기에만 남아 있어서 여기서는 복사할 수 없어요. 여기서 새로 만들면 이전 링크는 꺼져요.',
  emailHint: '메일은 보내지 않아요. 그 이메일 계정으로 TripDiary에 로그인하면 초대가 보여요.',
  emailApple: "Apple로 로그인하면서 '이메일 가리기'를 고른 사람, 이메일이 없는 카카오 계정에는 닿지 않을 수 있어요. 그럴 땐 편집 링크를 보내 주세요.",
  publicNote: "보기만 하는 공개 일정은 '공유 일정으로 올리기'에서 따로 만들어요.",
  nicknameHint: '멤버에게는 닉네임만 보여요. 이메일은 보이지 않아요.',
  clashBody: (n: number) => `이 기기에 같은 여행 번호를 쓰는 여행이 이미 있어서, 같이 쓰는 여행 ${n}개를 가져오지 않았어요. 같은 여행을 백업 파일로 불러왔을 때 주로 생겨요. 이 기기의 기록은 그대로예요.`,
  clashAfterJoin: '참여했어요. 그런데 이 기기에 같은 여행 번호를 쓰는 여행이 있어서 아직 가져오지 못했어요. 이 기기의 기록은 그대로예요.',
  clashResolveHint: '이 기기의 여행을 새 번호의 여행으로 옮긴 뒤 같이 쓰는 여행을 받아요. 내용은 그대로 남아요.',
} as const;
