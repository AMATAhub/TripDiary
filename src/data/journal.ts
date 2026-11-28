/**
 * 아직 저장 안 된 변경 기록 (write journal).
 *
 * store는 화면을 먼저 바꾸고 IndexedDB 쓰기를 뒤에서 해요. 그 사이 새로고침·탭 닫기가 오면 쓰기가 끝나지 못해요.
 * 그래서 쓰기를 큐에 넣는 순간 그 항목의 **마지막 모습**을 localStorage에 동기로 남기고, IndexedDB 저장이 끝나면 지워요.
 * 다음 실행 때 store.init()이 첫 화면 전에 남은 기록을 검증(zod)하고 src/domain/journal.ts 규칙으로 저장소에 넣어요.
 *
 * - 키: `ttotteona:journal:v1:<탭 id>:<항목 키>` → 같은 항목은 탭마다 마지막 하나만 남아요(크기 제한).
 * - 탭 id는 문서(로드)마다 새로 정해요. 살아 있는 탭은 Web Locks로 자기 이름의 잠금을 쥐고 있어서,
 *   다른 탭이 시작할 때 아직 살아 있는 탭의 기록은 건드리지 않아요(그 탭이 직접 저장해요). Web Locks가 없으면 모두 넣어요(규칙이 멱등).
 *   열려 있는 탭은 다른 탭이 닫히길(잠금이 풀리길) 기다렸다가, 닫힌 탭이 저장하지 못한 기록을 바로 넣어요(다음 실행까지 기다리지 않아요).
 *   넣기는 탭끼리 한 번에 하나만 해요(REPLAY_LOCK).
 * - 크기: 기록 하나 ≤ 750k자, 이 탭 기록 합계 ≤ 1.5M자. 넘거나 localStorage가 차서 못 남기면 false → store가 그동안만 닫기 경고를 띄워요.
 * - 사진 파일(Blob)은 담지 않아요. 사진 추가는 화면이 저장 끝까지 기다리는 흐름이에요.
 */
import '@/domain/zodConfig';
import { z } from 'zod';

export const JOURNAL_PREFIX = 'ttotteona:journal:v1:';
/** 전체 초기화(clearAll) 시각. 이보다 먼저 남은 기록은 버려요(초기화한 여행이 되살아나지 않게). */
export const JOURNAL_RESET_KEY = 'ttotteona:journal-reset:v1';
const LOCK_PREFIX = 'ttotteona:journal-tab:';
/** 남은 기록 넣기를 여러 탭이 동시에 하지 않게 잡는 잠금 */
const REPLAY_LOCK = 'ttotteona:journal-replay';
export const MAX_ENTRY_CHARS = 750_000;
export const MAX_TAB_CHARS = 1_500_000;

export type JournalKind = 'trip' | 'preferences' | 'photo';

export const journalEntrySchema = z.object({
  v: z.literal(1),
  tab: z.string().min(1).max(64),
  seq: z.number().int().min(0),
  /** 기록한 시각 (getNow) */
  at: z.string().min(10).max(40),
  kind: z.enum(['trip', 'preferences', 'photo']),
  /** 항목 id (설정은 'preferences') */
  id: z.string().min(1).max(200),
  op: z.enum(['put', 'delete']),
  value: z.unknown().optional(),
  /** 여행: 기록 당시 저장소에 있던 rev (없었으면 null) · 사진: 기록 당시 저장소의 사진 정보 (없었으면 null) */
  base: z.unknown().optional(),
});
export type JournalEntry = z.infer<typeof journalEntrySchema>;

export interface StoredJournalEntry {
  storageKey: string;
  entry: JournalEntry;
}

type JournalStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;

export interface TabLocks {
  /** 이 탭이 살아 있는 동안 쥐고 있을 잠금 */
  hold(name: string): void;
  /** 지금 누군가 쥐고 있는 잠금 이름들. 알 수 없으면 null */
  held(): Promise<Set<string> | null>;
  /** 그 잠금이 풀릴 때(그 탭이 닫힐 때) 끝나요. 없으면 기다리지 않아요. */
  whenReleased?(name: string): Promise<void>;
  /** 같은 이름으로 한 번에 하나만 실행해요(탭끼리). 없으면 바로 실행해요. */
  exclusive?<T>(name: string, task: () => Promise<T>): Promise<T>;
}

/** Web Locks로 구현한 탭 생존 표시. 없으면 null. */
export function webTabLocks(): TabLocks | null {
  if (typeof navigator === 'undefined' || !navigator.locks) return null;
  const locks = navigator.locks;
  return {
    hold(name) {
      // 탭이 닫힐 때까지 놓지 않아요(문서가 사라지면 브라우저가 풀어요).
      void locks.request(name, () => new Promise<void>(() => undefined)).catch(() => undefined);
    },
    async held() {
      try {
        const snapshot = await locks.query();
        return new Set((snapshot.held ?? []).flatMap((lock) => (lock.name ? [lock.name] : [])));
      } catch {
        return null;
      }
    },
    async whenReleased(name) {
      // 그 탭이 쥔 잠금을 기다렸다가 받자마자 놓아요(탭 id는 문서마다 새로 정해서 다시 쓰이지 않아요)
      await locks.request(name, async () => undefined);
    },
    exclusive(name, task) {
      return locks.request(name, task) as ReturnType<typeof task>;
    },
  };
}

function defaultStorage(): JournalStorage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

function newTabId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  } catch {
    /* 아래로 */
  }
  return `t${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
}

export class WriteJournal {
  readonly tabId: string;
  private seq = 0;
  /** 이 탭이 남긴 기록의 크기 (storageKey → 글자 수) */
  private sizes = new Map<string, number>();

  constructor(
    private readonly storage: JournalStorage | null = defaultStorage(),
    private readonly locks: TabLocks | null = webTabLocks(),
    tabId: string = newTabId(),
  ) {
    this.tabId = tabId;
    this.locks?.hold(LOCK_PREFIX + this.tabId);
  }

  get available(): boolean {
    return this.storage !== null;
  }

  private keyOf(kind: JournalKind, id: string, tab = this.tabId): string {
    return `${JOURNAL_PREFIX}${tab}:${kind}:${id}`;
  }

  nextSeq(): number {
    this.seq += 1;
    return this.seq;
  }

  /**
   * 항목의 마지막 모습을 동기로 남겨요. 남기지 못하면(저장소 없음·너무 큼·가득 참) false.
   * 실패해도 같은 항목의 예전 기록은 지워서, 다음 실행 때 더 오래된 모습이 들어가지 않게 해요.
   */
  write(entry: JournalEntry): boolean {
    if (!this.storage) return false;
    const storageKey = this.keyOf(entry.kind, entry.id);
    let text: string;
    try {
      text = JSON.stringify(entry);
    } catch {
      this.removeKey(storageKey);
      return false;
    }
    const others = [...this.sizes].reduce((sum, [key, size]) => (key === storageKey ? sum : sum + size), 0);
    if (text.length > MAX_ENTRY_CHARS || others + text.length > MAX_TAB_CHARS) {
      this.removeKey(storageKey);
      return false;
    }
    try {
      this.storage.setItem(storageKey, text);
      this.sizes.set(storageKey, text.length);
      return true;
    } catch {
      this.removeKey(storageKey);
      return false;
    }
  }

  /** 저장이 끝난(또는 되돌린) 항목의 기록을 지워요. */
  remove(kind: JournalKind, id: string): void {
    this.removeKey(this.keyOf(kind, id));
  }

  removeKey(storageKey: string): void {
    this.sizes.delete(storageKey);
    try {
      this.storage?.removeItem(storageKey);
    } catch {
      /* 무시: 다음 실행 때 규칙이 이미 저장된 것으로 보고 지워요 */
    }
  }

  /**
   * 다음 실행에서 넣을 기록: 닫힌 탭(잠금이 풀린 탭)이 남긴 것만, 기록 시각 순서로.
   * 형식이 틀린 기록과 초기화 전에 남은 기록은 여기서 지워요.
   */
  async orphans(): Promise<StoredJournalEntry[]> {
    if (!this.storage) return [];
    const live = (await this.locks?.held()) ?? null;
    let resetAt: string;
    const keys: string[] = [];
    try {
      resetAt = this.storage.getItem(JOURNAL_RESET_KEY) ?? '';
      for (let index = 0; index < this.storage.length; index += 1) {
        const key = this.storage.key(index);
        if (key?.startsWith(JOURNAL_PREFIX)) keys.push(key);
      }
    } catch {
      return [];
    }
    const out: StoredJournalEntry[] = [];
    for (const storageKey of keys) {
      let raw: unknown;
      try {
        raw = JSON.parse(this.storage.getItem(storageKey) ?? 'null');
      } catch {
        raw = null;
      }
      const parsed = journalEntrySchema.safeParse(raw);
      if (!parsed.success || storageKey !== this.keyOf(parsed.data.kind, parsed.data.id, parsed.data.tab)) {
        this.removeKey(storageKey);
        continue;
      }
      if (resetAt && parsed.data.at <= resetAt) {
        this.removeKey(storageKey);
        continue;
      }
      if (parsed.data.tab === this.tabId) continue;
      if (live?.has(LOCK_PREFIX + parsed.data.tab)) continue;
      out.push({ storageKey, entry: parsed.data });
    }
    return out.sort((a, b) => (a.entry.at < b.entry.at ? -1 : a.entry.at > b.entry.at ? 1 : a.entry.seq - b.entry.seq));
  }

  /** 지금 살아 있는 다른 탭 id (그 탭이 닫히면 남긴 기록을 넣으려고 기다려요). 알 수 없으면 빈 목록. */
  async otherLiveTabs(): Promise<string[]> {
    const live = (await this.locks?.held()) ?? null;
    if (!live) return [];
    return [...live].filter((name) => name.startsWith(LOCK_PREFIX)).map((name) => name.slice(LOCK_PREFIX.length)).filter((tab) => tab !== this.tabId);
  }

  /** 그 탭이 닫힐 때(잠금이 풀릴 때) 끝나요. 기다릴 수 없으면 null. */
  whenTabClosed(tab: string): Promise<void> | null {
    return this.locks?.whenReleased ? this.locks.whenReleased(LOCK_PREFIX + tab) : null;
  }

  /** 남은 기록 넣기는 탭끼리 한 번에 하나만 (먼저 넣은 탭이 기록을 지우면 다음 탭은 넣을 게 없어요) */
  exclusiveReplay<T>(task: () => Promise<T>): Promise<T> {
    return this.locks?.exclusive ? this.locks.exclusive(REPLAY_LOCK, task) : task();
  }

  /** 전체 초기화: 모든 탭의 기록을 지우고 초기화 시각을 남겨요. */
  clearAll(nowIso: string): void {
    if (!this.storage) return;
    try {
      const keys: string[] = [];
      for (let index = 0; index < this.storage.length; index += 1) {
        const key = this.storage.key(index);
        if (key?.startsWith(JOURNAL_PREFIX)) keys.push(key);
      }
      keys.forEach((key) => this.removeKey(key));
      this.storage.setItem(JOURNAL_RESET_KEY, nowIso);
    } catch {
      /* 무시 */
    }
  }
}
