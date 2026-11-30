/** 같이 편집 오류 코드 (supabase/README.md §8-3). SDK 없이 읽을 수 있게 따로 뒀어요. */
export const COLLAB_ERRORS = {
  /** 옛 push_trip으로 멤버가 있는 여행을 씀 */
  requiresV2: 'TD001',
  /** 여행이 없거나 소유자·멤버가 아님 */
  noAccess: 'TD002',
  /** 역할로 못 하는 일 (편집자의 삭제, 소유자의 나가기 …) */
  forbidden: 'TD003',
  /** 대기 중 이메일 초대 20개 초과 */
  limit: 'TD004',
} as const;

/** 서버 오류의 code (없으면 null) */
export function errorCode(error: unknown): string | null {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = (error as { code: unknown }).code;
    return typeof code === 'string' ? code : null;
  }
  return null;
}
