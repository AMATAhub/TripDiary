/** 장애 주입 스위치 (?debug=1 패널에서 켜요). 저장소 구현이 쓰기 전에 확인해요. */
export interface Faults {
  saveFail: boolean;
  quotaExceeded: boolean;
  delayMs: number;
  offline: boolean;
  tileFail: boolean;
  noGlass: boolean;
}

const KEY = 'ttotteona:debug:faults';
const defaults: Faults = { saveFail: false, quotaExceeded: false, delayMs: 0, offline: false, tileFail: false, noGlass: false };
const listeners = new Set<() => void>();

function read(): Faults {
  try {
    const raw = sessionStorage.getItem(KEY);
    return raw ? { ...defaults, ...(JSON.parse(raw) as Partial<Faults>) } : { ...defaults };
  } catch {
    return { ...defaults };
  }
}

let current: Faults = typeof sessionStorage !== 'undefined' ? read() : { ...defaults };

export function getFaults(): Faults {
  return current;
}

export function setFaults(patch: Partial<Faults>): void {
  current = { ...current, ...patch };
  try {
    sessionStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    /* 무시 */
  }
  listeners.forEach((listener) => listener());
}

export function subscribeFaults(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export class StorageFaultError extends Error {
  constructor(public readonly kind: 'fail' | 'quota') {
    super(kind === 'quota' ? 'QuotaExceededError' : 'StorageWriteFailed');
    this.name = kind === 'quota' ? 'QuotaExceededError' : 'StorageWriteFailed';
  }
}

/** 쓰기 직전에 불러요. 켜진 장애가 있으면 지연시키거나 실패시켜요. */
export async function applyWriteFaults(): Promise<void> {
  const faults = current;
  if (faults.delayMs > 0) await new Promise((resolve) => setTimeout(resolve, faults.delayMs));
  if (faults.quotaExceeded) throw new StorageFaultError('quota');
  if (faults.saveFail) throw new StorageFaultError('fail');
}
