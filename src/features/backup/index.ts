/**
 * 백업 모듈의 공개 API (UI 없음). 설정 화면은 여기서만 가져와요.
 *
 *   // 기록만 (JSON, 사진 파일 없음)
 *   const { blob, fileName, summary } = exportBackup(store.getState());
 *   downloadBlob(blob, fileName);
 *
 *   // 사진까지 (ZIP: backup.json + photos/<id>.jpg + photos/<id>.thumb.jpg)
 *   const estimate = await estimateBackupZip(store.getState(), store.getPhotoBlob.bind(store));
 *   const zip = await exportBackupZip(store.getState(), store.getPhotoBlob.bind(store), { onProgress });
 *   downloadBlob(zip.blob, zip.fileName);
 *
 *   const parsed = await parseBackupFile(file);      // JSON·ZIP 모두 (앞 바이트로 구분)
 *   if (parsed.ok) await applyBackup(store, parsed, 'append', { onProgress });
 */
export {
  BACKUP_MESSAGES,
  MAX_BACKUP_BYTES,
  MAX_BACKUP_ZIP_BYTES,
  PROFILE_PHOTO_TRIP_ID,
  applyBackup,
  backupFileName,
  estimateBackupZip,
  exportBackup,
  exportBackupZip,
  parseBackupFile,
  parseBackupText,
  type ApplyMode,
  type ApplyOptions,
  type ApplyResult,
  type BackupArchive,
  type BackupCounts,
  type BackupErrorKind,
  type BackupFormat,
  type ExportOptions,
  type ExportSummary,
  type ParsedBackup,
  type ParsedBackupError,
  type ParsedBackupOk,
  type SkipReason,
  type ZipEstimate,
  type ZipExportOptions,
  type ZipExportSummary,
} from './backup';
export { downloadBlob, safeFileName } from './download';
export { ARCHIVE_LIMITS, type ArchiveProgress, type PhotoBlobGetter } from './photoArchive';
export { sanitizeImageRef, sanitizeUrl } from './sanitize';
export { ZIP_MAX_BYTES, ZipError, ZipWriter, crc32, looksLikeZip, readZipDirectory, readZipEntry, unsafeNameReason, type ZipEntry } from './zip';
