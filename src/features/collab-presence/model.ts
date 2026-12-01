/** 같이 편집 표시의 순수 규칙: 어떤 표시가 이 칸·줄에 붙는지와 글자 (docs/design/collab.md 7-1·7-3·7-6) */

export interface PresenceEditor {
  userId: string;
  nickname: string;
  /** 토큰 이름 (--presence-1 … --presence-6) */
  color: string;
  field: string | null;
}

/** 칸 모드: 경로가 같은 사람만 */
export function editorsOfCell<T extends PresenceEditor>(others: readonly T[], path: string | null): T[] {
  if (!path) return [];
  return others.filter((other) => other.field === path);
}

/**
 * 줄 모드: 그 항목(경로) 자체나 그 아래 칸을 고치는 사람. 단, 그 칸이 화면에 칸으로 그려져 있으면 칸에만 표시해요.
 * 예: 줄 'schedule.s1' ← 'schedule.s1.time'(시각 칸이 닫혀 있을 때)
 */
export function editorsOfRow<T extends PresenceEditor>(others: readonly T[], path: string | null, shownCells: ReadonlySet<string>): T[] {
  if (!path) return [];
  const prefix = `${path}.`;
  return others.filter((other) => !!other.field && (other.field === path || other.field.startsWith(prefix)) && !shownCells.has(other.field));
}

/** 다시 그릴지 가늠하는 짧은 열쇠 */
export function editorsKey(editors: readonly PresenceEditor[]): string {
  return editors.map((editor) => `${editor.userId}\u0000${editor.nickname}\u0000${editor.color}`).join('\u0001');
}

/** 이름표: "민지", 둘 이상이면 "민지 +1" */
export function tagText(editors: readonly PresenceEditor[]): string {
  const first = editors[0];
  if (!first) return '';
  return editors.length > 1 ? `${first.nickname} +${editors.length - 1}` : first.nickname;
}

function names(editors: readonly PresenceEditor[]): string {
  return editors.map((editor) => `${editor.nickname}님`).join(', ');
}

/** 칸 설명(aria-describedby): "민지님이 편집 중이에요" */
export function describeText(editors: readonly PresenceEditor[]): string {
  return editors.length ? `${names(editors)}이 편집 중이에요` : '';
}

/** 같은 칸을 나도 고칠 때 칸 아래 한 줄 (7-3) */
export function sameFieldText(editors: readonly PresenceEditor[]): string {
  return editors.length ? `${names(editors)}도 이 칸을 고치고 있어요. 나중에 저장한 값이 남아요.` : '';
}

/** 토큰 이름 → CSS 값. 멤버 색 토큰이 아니면 먹색으로 그려요. */
export function colorVar(token: string): string {
  return /^--presence-[1-6]$/.test(token) ? `var(${token})` : 'var(--presence-6)';
}
