/**
 * 백업 모듈의 공개 API (UI 없음). 설정 화면은 여기서만 가져와요.
 *
 *   const { blob, fileName, summary } = exportBackup(store.getState());
 *   downloadBlob(blob, fileName);
 *
 *   const parsed = await parseBackupFile(file);      // 미리보기: parsed.summary / parsed.message
 *   if (parsed.ok) await applyBackup(store, parsed);  // 기본 'append'
 */
export {
  BACKUP_MESSAGES,
  MAX_BACKUP_BYTES,
  applyBackup,
  backupFileName,
  exportBackup,
  parseBackupFile,
  parseBackupText,
  type ApplyMode,
  type ApplyResult,
  type BackupCounts,
  type BackupErrorKind,
  type BackupFormat,
  type ExportOptions,
  type ExportSummary,
  type ParsedBackup,
  type ParsedBackupError,
  type ParsedBackupOk,
  type SkipReason,
} from './backup';
export { downloadBlob, safeFileName } from './download';
export { sanitizeImageRef, sanitizeUrl } from './sanitize';
