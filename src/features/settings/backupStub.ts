export type ParsedBackup = { trips: unknown[]; photos: unknown[] };
export function exportBackup(_s: unknown) { return { blob: new Blob(['{}']), fileName: 'x.json', summary: {} }; }
export async function parseBackupFile(file: File): Promise<ParsedBackup> { const j = JSON.parse(await file.text()); return { trips: j.trips ?? [], photos: [] }; }
export async function applyBackup(_s: unknown, _p: ParsedBackup, _m: string) { return { added: 1, skipped: 0 }; }
export function downloadBlob(_b: Blob, _n: string) {}
