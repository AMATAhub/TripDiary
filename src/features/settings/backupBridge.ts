/** 데이터 안전 담당의 `@/features/backup` 를 설정 화면에서 쓰는 얇은 연결부. */
import type { AppState, AppStore } from "@/data/store";
import {
  type ArchiveProgress,
  type ExportSummary,
  type ZipEstimate,
  type ZipExportSummary,
  downloadBlob,
  estimateBackupZip,
  exportBackup,
  exportBackupZip,
} from "@/features/backup";

export {
  BACKUP_MESSAGES,
  MAX_BACKUP_BYTES,
  MAX_BACKUP_ZIP_BYTES,
  ZipError,
  applyBackup,
  parseBackupFile,
} from "@/features/backup";
export type {
  ApplyResult,
  ArchiveProgress,
  ParsedBackup,
  ParsedBackupOk,
  ZipEstimate,
} from "@/features/backup";

/** 기록만 담은 JSON을 내려받아요 (사진 파일 없음). */
export function downloadBackupOf(state: AppState): ExportSummary {
  const { blob, fileName, summary } = exportBackup(state);
  downloadBlob(blob, fileName);
  return summary;
}

const getterOf = (store: AppStore) => (id: string, variant: "full" | "thumb") =>
  store.getPhotoBlob(id, variant);

/** 사진까지 담은 ZIP의 예상 크기 (사진 파일 크기 합) */
export function estimatePhotoBackup(
  store: AppStore,
  signal?: AbortSignal,
): Promise<ZipEstimate> {
  return estimateBackupZip(store.getState(), getterOf(store), { signal });
}

/** 사진까지 담은 ZIP을 만들어 내려받아요. 멈추면 AbortError, 너무 크면 ZipError('too-large'). */
export async function downloadPhotoBackupOf(
  store: AppStore,
  onProgress: (progress: ArchiveProgress) => void,
  signal?: AbortSignal,
): Promise<ZipExportSummary> {
  await store.flush();
  const { blob, fileName, summary } = await exportBackupZip(
    store.getState(),
    getterOf(store),
    { onProgress, signal },
  );
  if (signal?.aborted) throw new DOMException("aborted", "AbortError");
  downloadBlob(blob, fileName);
  return summary;
}

/** 1.2MB 같은 읽기 쉬운 크기 */
export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))}KB`;
  if (bytes < 1024 * 1024 * 1024)
    return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)}GB`;
}
