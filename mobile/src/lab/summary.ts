/** "결과 복사"용 일반 텍스트 요약. 클립보드에만 넣고 어디에도 보내지 않아요. */
import { formatLatLng } from './exif';
import type { MethodInfo, MethodResult, PhotoReport } from './types';

const STATUS_TEXT: Record<MethodResult['status'], string> = {
  idle: '실행 안 함',
  running: '실행 중',
  done: '완료',
  canceled: '취소함',
  error: '오류',
};

export function statusText(result: MethodResult): string {
  return STATUS_TEXT[result.status];
}

export function photoHasLocation(photo: PhotoReport): boolean {
  return photo.readings.some((reading) => reading.lat !== undefined && reading.lng !== undefined);
}

function photoLines(photo: PhotoReport, index: number): string[] {
  const lines = [
    `  [${index + 1}] ${photo.name}`,
    `      uri: ${photo.uri}`,
    `      촬영: ${photo.takenAt ?? '없음'} | 기기: ${photo.device ?? '없음'}`,
  ];
  for (const reading of photo.readings) {
    lines.push(`      - ${reading.via}: ${formatLatLng(reading.lat, reading.lng)}${reading.error ? ` (${reading.error})` : ''}`);
  }
  if (photo.notes.length > 0) lines.push(`      ${photo.notes.join(' | ')}`);
  return lines;
}

export function buildSummary(header: string[], entries: { info: MethodInfo; result: MethodResult }[]): string {
  const lines = ['TripDiary 사진 위치 실험 결과', ...header, ''];
  for (const { info, result } of entries) {
    const withLocation = result.photos.filter(photoHasLocation).length;
    lines.push(`${info.title} — ${statusText(result)}${result.photos.length > 0 ? `, 위치 있음 ${withLocation}/${result.photos.length}` : ''}`);
    if (result.error) lines.push(`  오류: ${result.error}`);
    for (const note of result.notes) lines.push(`  ${note}`);
    result.photos.forEach((photo, index) => lines.push(...photoLines(photo, index)));
    lines.push('');
  }
  return lines.join('\n');
}
