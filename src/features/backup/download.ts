/** Blob을 파일로 내려받게 해요 (object URL + 숨긴 링크). innerHTML을 쓰지 않아요. */
export function safeFileName(name: string): string {
  const visible = [...name].filter((ch) => ch.charCodeAt(0) >= 0x20 && ch.charCodeAt(0) !== 0x7f).join('');
  const cleaned = visible.replace(/[<>:"/\\|?*]/g, '').replace(/^\.+/, '').trim().slice(0, 120);
  return cleaned || 'ttotteona-backup.json';
}

export function downloadBlob(blob: Blob, fileName: string, doc: Document = document): void {
  const url = URL.createObjectURL(blob);
  const link = doc.createElement('a');
  link.href = url;
  link.download = safeFileName(fileName);
  link.rel = 'noopener';
  link.style.display = 'none';
  doc.body.appendChild(link);
  try {
    link.click();
  } finally {
    link.remove();
    // 바로 해제하면 일부 브라우저(사파리)에서 내려받기가 끊겨요.
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
}
