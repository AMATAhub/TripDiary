/**
 * 데이터 안전 담당의 `@/features/backup` 를 설정 화면에서 쓰는 얇은 연결부.
 * 가져오기 미리보기 모양이 바뀌어도 이 파일만 고치면 돼요.
 */
import type { AppState } from '@/data/store';
import { type ParsedBackup, applyBackup, downloadBlob, exportBackup, parseBackupFile } from '@/features/backup';

export { applyBackup, parseBackupFile };
export type { ParsedBackup };

export function downloadBackupOf(state: AppState): void {
  const { blob, fileName } = exportBackup(state);
  downloadBlob(blob, fileName);
}

export interface ImportPreview {
  trips: number;
  photos: number;
  /** 건너뛰는 항목과 이유 */
  skipped: { label: string; reason: string }[];
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}
function count(value: unknown): number {
  return Array.isArray(value) ? value.length : typeof value === 'number' ? value : 0;
}

/** 파일에서 읽은 내용을 화면용 요약으로 바꿔요 (알 수 없는 모양은 0으로 둬요) */
export function describeParsed(parsed: ParsedBackup): ImportPreview {
  const raw = asRecord(parsed);
  const summary = asRecord(raw.summary);
  const backup = asRecord(raw.backup);
  const skippedRaw = raw.skipped ?? summary.skipped ?? [];
  const skipped = Array.isArray(skippedRaw)
    ? skippedRaw.map((item) => {
        const entry = asRecord(item);
        return { label: String(entry.label ?? entry.name ?? entry.id ?? '항목'), reason: String(entry.reason ?? '읽을 수 없어요') };
      })
    : [];
  return {
    trips: count(raw.trips ?? backup.trips ?? summary.trips ?? summary.tripCount),
    photos: count(raw.photos ?? backup.photos ?? summary.photos ?? summary.photoCount),
    skipped,
  };
}

export function describeApplied(result: unknown): { added: number; skipped: number } {
  const raw = asRecord(result);
  return { added: count(raw.added ?? raw.trips ?? raw.tripsAdded), skipped: count(raw.skipped ?? raw.tripsSkipped) };
}
