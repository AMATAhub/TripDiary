/** 데이터 안전 담당의 `@/features/backup` 를 설정 화면에서 쓰는 얇은 연결부. */
import type { AppState } from '@/data/store';
import { applyBackup, downloadBlob, exportBackup, parseBackupFile } from '@/features/backup';

export { applyBackup, parseBackupFile };
export type { ApplyResult, ParsedBackup, ParsedBackupOk } from '@/features/backup';

export function downloadBackupOf(state: AppState): void {
  const { blob, fileName } = exportBackup(state);
  downloadBlob(blob, fileName);
}
