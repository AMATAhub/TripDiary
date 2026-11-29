/**
 * 앱 껍데기가 기억해야 하는 작은 표시(예: 사진 권한 안내를 이미 보였는지)를 문서 폴더의 JSON 파일 하나에 둬요.
 * expo-file-system을 고른 이유: Expo 공식 모듈이고 사진 실험 빌드에서 이 기기들에 이미 들어가 봤어요.
 * 값이 하나뿐이라 AsyncStorage(별도 네이티브 저장소)를 더할 필요가 없어요. 앱을 지우면 같이 지워져요.
 * 읽기·쓰기에 실패해도 앱은 계속 돌아요(안내가 한 번 더 보일 수 있을 뿐이에요).
 */
import { File, Paths } from 'expo-file-system';

export type ShellFlags = {
  /** 사진 권한 안내 시트를 보였는지 (이미 권한이 있어서 건너뛴 경우도 true) */
  photoPermissionAsked?: boolean;
};

const FILE_NAME = 'tripdiary-shell-flags.json';

function flagFile(): File {
  return new File(Paths.document, FILE_NAME);
}

export function readFlags(): ShellFlags {
  try {
    const file = flagFile();
    if (!file.exists) return {};
    const value: unknown = JSON.parse(file.textSync());
    if (!value || typeof value !== 'object') return {};
    const flags = value as Record<string, unknown>;
    return { photoPermissionAsked: flags.photoPermissionAsked === true };
  } catch {
    return {};
  }
}

export function writeFlags(patch: ShellFlags): void {
  try {
    const next = { ...readFlags(), ...patch };
    const file = flagFile();
    if (!file.exists) file.create({ intermediates: true });
    file.writeSync(JSON.stringify(next));
  } catch {
    /* 저장하지 못해도 이번 실행은 그대로 둬요 */
  }
}
