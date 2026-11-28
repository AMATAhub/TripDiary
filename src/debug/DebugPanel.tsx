/**
 * 디버그 패널 (?debug=1). 상태 인스펙터, 데모 시드, 장애 주입, 가짜 시각, 테스트 사진.
 * App이 lazy로 불러와서 첫 번들에는 들어가지 않아요. 여기서 부르는 import도 이 파일 안에서만 써요.
 */
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useAppState, useStore } from '@/data/hooks';
import { demoTrips, sampleKyotoTrip, sampleOngoingTrip, samplePastTrip } from '@/data/seed';
import { addDays, dateInTimeZone, deviceTimeZone, formatFullDate, formatTimeKo } from '@/domain/date';
import { selectHome } from '@/domain/trip';
import { SCHEMA_VERSION, type Trip } from '@/domain/types';
import { type Faults, getFaults, setFaults, subscribeFaults } from '@/debug/faults';
import { getNow, isFakeNow, setFakeNow, subscribeClock } from '@/platform/clock';
import { type TestPhotoSpec, createPhotosFromSpecs, createTestPhotos } from './testPhotos';
import { toDatetimeLocal, wallClockToInstant } from './time';
import styles from './debug.module.css';

const FAULT_SWITCHES: { key: Exclude<keyof Faults, 'delayMs'>; label: string }[] = [
  { key: 'saveFail', label: '저장 실패' },
  { key: 'quotaExceeded', label: '용량 초과' },
  { key: 'offline', label: '오프라인' },
  { key: 'tileFail', label: '지도 타일 실패' },
  { key: 'noGlass', label: '유리 효과 끄기' },
];

const FIRST_RUN_KEY = 'first-run-done';

/** demoTrips(count)가 실제로 만드는 여행 수 (src/data/seed.ts: 4는 기본 묶음 5개) */
const SEED_TRIP_COUNT = { 1: 1, 4: 5, 50: 50 } as const;

function useFaults(): Faults {
  return useSyncExternalStore(subscribeFaults, getFaults, getFaults);
}

/** 가짜 시각이 바뀔 때, 그리고 1분마다 다시 그려요. */
function useClockTick(): void {
  const [, setTick] = useState(0);
  useEffect(() => {
    const bump = () => setTick((value) => value + 1);
    const timer = window.setInterval(bump, 30_000);
    const unsubscribe = subscribeClock(bump);
    return () => {
      window.clearInterval(timer);
      unsubscribe();
    };
  }, []);
}

export default function DebugPanel() {
  const store = useStore();
  const state = useAppState();
  const faults = useFaults();
  useClockTick();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [tripId, setTripId] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const [photoLinks, setPhotoLinks] = useState<{ name: string; url: string }[]>([]);
  const [fakeInput, setFakeInput] = useState('');
  const toggleRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const zone = deviceTimeZone();
  const now = getNow();

  const selected: Trip | undefined = useMemo(() => {
    const byId = state.trips.find((trip) => trip.id === tripId);
    if (byId) return byId;
    return selectHome(state.trips, now).next ?? state.trips[0];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.trips, tripId]);

  // E2E가 파일 입력에 넣을 수 있게 테스트 사진을 window에 열어 둬요.
  useEffect(() => {
    const target = window as unknown as { __ttotteona?: Record<string, unknown> };
    const api = (target.__ttotteona ??= {});
    api.store = store;
    api.setFaults = setFaults;
    api.setFakeNow = setFakeNow;
    api.demoTrips = (count: 1 | 4 | 50 = 4) => demoTrips(dateInTimeZone(getNow(), deviceTimeZone()), count);
    api.testPhotos = (options?: { startDate?: string; offset?: string; lat?: number; lng?: number }) => {
      const first = selectHome(store.getState().trips, getNow()).next ?? store.getState().trips[0];
      const startDate = options?.startDate ?? first?.startDate ?? dateInTimeZone(getNow(), deviceTimeZone());
      const destination = first?.destinations[0];
      return createTestPhotos({
        startDate,
        offset: options?.offset,
        lat: options?.lat ?? destination?.lat,
        lng: options?.lng ?? destination?.lng,
      });
    };
    api.testPhotosFrom = (specs: TestPhotoSpec[]) => createPhotosFromSpecs(specs);
    return () => {
      delete api.testPhotos;
      delete api.testPhotosFrom;
      delete api.demoTrips;
    };
  }, [store]);

  useEffect(() => () => photoLinks.forEach((link) => URL.revokeObjectURL(link.url)), [photoLinks]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        toggleRef.current?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  const today = dateInTimeZone(now, zone);

  const run = async (label: string, job: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    setMessage(`${label}…`);
    try {
      await job();
      setMessage(`${label} 완료`);
    } catch (error) {
      setMessage(`${label} 실패: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setBusy(false);
    }
  };

  const seed = (count: 1 | 4 | 50) => run(`여행 ${SEED_TRIP_COUNT[count]}개 넣기`, () => store.importTrips(demoTrips(today, count), [], { overwrite: true }));
  const clear = () =>
    run('전체 초기화', async () => {
      await store.clearAll();
      // 초기화 뒤 새로고침해도 체험용 샘플이 다시 생기지 않게 첫 실행 표시를 남겨요.
      await store.repository.setMeta(FIRST_RUN_KEY, true);
    });

  const jumpTo = (kind: 'first' | 'after') => {
    if (!selected) return;
    setTripId(selected.id); // 시각을 옮기면 "다음 여행"이 바뀌니, 지금 고른 여행에 고정해 둬요
    const date = kind === 'first' ? selected.startDate : addDays(selected.endDate, 1);
    setFakeNow(wallClockToInstant(date, '09:00', selected.timezone));
    setMessage(`가짜 시각: ${selected.name}의 현지 ${formatFullDate(date)} 오전 9시`);
  };

  const makePhotos = () =>
    run('테스트 사진 만들기', async () => {
      const destination = selected?.destinations[0];
      const files = await createTestPhotos({ startDate: selected?.startDate ?? today, lat: destination?.lat, lng: destination?.lng });
      setPhotoLinks(files.map((file) => ({ name: file.name, url: URL.createObjectURL(file) })));
    });

  const fakeValue = fakeInput || toDatetimeLocal(now, zone);
  const tripJson = selected ? JSON.stringify(selected, null, 2).slice(0, 20000) : '';

  return (
    <div data-debug-root="">
      <button
        ref={toggleRef}
        type="button"
        className={styles.toggle}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
      >
        디버그
      </button>
      {open ? (
        <section id={panelId} className={styles.panel} aria-label="디버그 패널">
          <h2 className={styles.title}>디버그 패널</h2>

          <fieldset className={styles.group}>
            <legend>상태</legend>
            <dl className={styles.dl}>
              <dt>여행</dt>
              <dd data-testid="dbg-trips">{state.trips.length}</dd>
              <dt>사진</dt>
              <dd data-testid="dbg-photos">{state.photos.length}</dd>
              <dt>공유 일정</dt>
              <dd data-testid="dbg-shared">{state.shared.length}</dd>
              <dt>저장소</dt>
              <dd>{state.storage.kind}</dd>
              <dt>영구 저장</dt>
              <dd>{state.storage.persisted === null ? '알 수 없음' : state.storage.persisted ? '예' : '아니요'}</dd>
              <dt>저장 상태</dt>
              <dd data-testid="dbg-save">{state.save}{state.failedWrites > 0 ? ` (실패 ${state.failedWrites})` : ''}</dd>
              <dt>스키마 버전</dt>
              <dd>{SCHEMA_VERSION}</dd>
            </dl>
            <label className={styles.field}>
              여행 고르기
              <select className={styles.input} value={selected?.id ?? ''} onChange={(event) => setTripId(event.target.value)} disabled={state.trips.length === 0}>
                {state.trips.length === 0 ? <option value="">여행이 없어요</option> : null}
                {state.trips.map((trip) => (
                  <option key={trip.id} value={trip.id}>
                    {trip.name} ({trip.startDate})
                  </option>
                ))}
              </select>
            </label>
            <details>
              <summary>선택한 여행 JSON</summary>
              <pre className={styles.json} tabIndex={0} aria-label="선택한 여행 JSON">{tripJson || '선택한 여행이 없어요'}</pre>
            </details>
          </fieldset>

          <fieldset className={styles.group}>
            <legend>데모 데이터</legend>
            <div className={styles.row}>
              <button type="button" className={styles.btn} disabled={busy} onClick={() => void seed(1)}>
                여행 1개
              </button>
              <button type="button" className={styles.btn} disabled={busy} onClick={() => void seed(4)}>
                여행 5개(시안 대조용)
              </button>
              <button type="button" className={styles.btn} disabled={busy} onClick={() => void seed(50)}>
                여행 50개
              </button>
              <button type="button" className={styles.btn} disabled={busy} onClick={() => void run('샘플 여행 넣기', () => store.importTrips([sampleKyotoTrip(today)], [], { overwrite: true }))}>
                샘플 여행 넣기
              </button>
              {/* 다이어리 단계별 화면 확인용: 여행 중(다낭, 오늘이 2일 차) · 다녀온 후(타이베이, 3주 전) 샘플 */}
              <button type="button" className={styles.btn} disabled={busy} onClick={() => void run('여행 중·다녀온 샘플 넣기', () => store.importTrips([sampleOngoingTrip(today), samplePastTrip(today)], [], { overwrite: true }))}>
                여행 중·다녀온 샘플
              </button>
              <button
                type="button"
                className={`${styles.btn} ${styles.btnDanger}`}
                disabled={busy}
                onClick={() => {
                  if (!confirmClear) {
                    setConfirmClear(true);
                    window.setTimeout(() => setConfirmClear(false), 4000);
                    return;
                  }
                  setConfirmClear(false);
                  void clear();
                }}
              >
                {confirmClear ? '정말 초기화할까요? 한 번 더 눌러요' : '전체 초기화'}
              </button>
            </div>
            <p className={styles.status} role="status">{message}</p>
          </fieldset>

          <fieldset className={styles.group}>
            <legend>장애 주입</legend>
            <div className={styles.row}>
              {FAULT_SWITCHES.map(({ key, label }) => (
                <label key={key} className={styles.check}>
                  <input type="checkbox" checked={faults[key]} onChange={(event) => setFaults({ [key]: event.target.checked })} />
                  {label}
                </label>
              ))}
            </div>
            <label className={styles.field}>
              저장 지연 (ms)
              <input
                className={styles.input}
                type="number"
                min={0}
                step={100}
                value={faults.delayMs}
                onChange={(event) => setFaults({ delayMs: Math.max(0, Number(event.target.value) || 0) })}
              />
            </label>
          </fieldset>

          <fieldset className={styles.group}>
            <legend>가짜 현재 시각</legend>
            <p className={styles.note} data-testid="dbg-now">
              지금: {formatFullDate(today)} {formatTimeKo(toDatetimeLocal(now, zone).slice(11, 16))} ({zone}) {isFakeNow() ? '· 가짜 시각' : '· 실제 시각'}
            </p>
            <label className={styles.field}>
              날짜와 시각 (기기 시간대)
              <input
                className={styles.input}
                type="datetime-local"
                value={fakeValue}
                onChange={(event) => {
                  setFakeInput(event.target.value);
                  const parsed = event.target.value ? wallClockToInstant(event.target.value.slice(0, 10), event.target.value.slice(11, 16), zone) : null;
                  if (parsed) setFakeNow(parsed);
                }}
              />
            </label>
            <div className={styles.row}>
              <button type="button" className={styles.btn} disabled={!selected} onClick={() => jumpTo('first')}>
                다음 여행 첫날로
              </button>
              <button type="button" className={styles.btn} disabled={!selected} onClick={() => jumpTo('after')}>
                다음 여행 끝난 다음 날로
              </button>
              <button
                type="button"
                className={styles.btn}
                onClick={() => {
                  setFakeNow(null);
                  setFakeInput('');
                  setMessage('실제 시각으로 돌아왔어요');
                }}
              >
                실제 시각으로
              </button>
            </div>
            <p className={styles.note}>위 두 버튼은 위에서 고른 여행(처음엔 다음 여행)의 현지 오전 9시로 옮겨요.</p>
          </fieldset>

          <fieldset className={styles.group}>
            <legend>기기 시간대</legend>
            <p className={styles.note} data-testid="dbg-zone">
              지금 기기 시간대: {zone}. 브라우저 안에서는 바꿀 수 없어요. 자동 테스트는 Playwright 컨텍스트의 timezoneId 옵션으로 옮겨요.
            </p>
          </fieldset>

          <fieldset className={styles.group}>
            <legend>테스트 사진</legend>
            <p className={styles.note}>촬영 정보+GPS, GPS 없음, 시간대 정보 없음, 여행 기간 밖, 첫 사진과 같은 사진 5장이에요. E2E에서는 window.__ttotteona.testPhotos()로 받아요.</p>
            <div className={styles.row}>
              <button type="button" className={styles.btn} disabled={busy} onClick={() => void makePhotos()}>
                테스트 사진 세트 넣기
              </button>
            </div>
            {photoLinks.length > 0 ? (
              <ul className={styles.links} aria-label="내려받을 테스트 사진">
                {photoLinks.map((link) => (
                  <li key={link.name}>
                    <a href={link.url} download={link.name}>
                      {link.name}
                    </a>
                  </li>
                ))}
              </ul>
            ) : null}
          </fieldset>
        </section>
      ) : null}
    </div>
  );
}
