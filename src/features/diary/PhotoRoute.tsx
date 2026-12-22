import { type ReactNode, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { BedDouble, Check, ChevronDown, Footprints, Images, MapPin, PenLine, Plane, Plus, Route, Wand2 } from 'lucide-react';
import { usePreferences, useStore } from '@/data/hooks';
import { formatMonthDayWeek } from '@/domain/date';
import { thresholdsFromPreferences } from '@/domain/photoMatch';
import type { PhotoLook } from '@/domain/photoLook';
import { type AutoPins, autoRoutePins, importOrder, lacksGps, needsPinTime, photoSpots } from '@/domain/photoRoutePin';
import type { PhotoMeta, Trip } from '@/domain/types';
import { photoLook } from '@/platform/photoLook';
import { Button, Card, CardHead, Chip, Cover, Icon, cx } from '@/ui';
import { boardDayLabel, boardMove } from '@/features/photoflow/boardMove';
import { progressStep } from '@/features/photoflow/flowEdit';
import { type BoardMove, type BoardStop, TravelBoardMap } from '@/ui/TravelBoardMap';
import { type RouteStop, diaryFlow, flowTripKey, routeDay } from './diaryFlow';
import { RouteDrawDialog } from './RouteDrawDialog';
import { type StopNameTarget, StopNameDialog } from './StopNameDialog';
import type { VisitDraft } from './useDiaryActions';
import styles from './diary.module.css';

/**
 * 사진 동선: "이렇게 다니셨어요" 미리보기와 같은 흐름 엔진으로 여행 사진 전체를 한 번 묶고, 고른 날의 머문 곳을 시간순으로 보여 줘요.
 * 새벽 사진은 전날 밤 끝에("다음 날 01:10"), 이동은 거리·시간으로 추정("약 1.2 km · 15분 · 걸어서(추정)"), 밤·아침이 같은 곳이면 숙소(추정).
 * 한 번 눌러 방문 기록으로 남겨요(시각·장소가 채워진 채로 열려요).
 */
/** 오른쪽 칸에서는 카드, 폰의 "사진 동선" 탭(플래그 diary.routeTab)에서는 탭 칸 안의 묶음이에요(카드 안에 카드를 겹치지 않게) */
function RouteBox({ inTab, children }: { inTab: boolean; children: ReactNode }) {
  return inTab ? (
    <section className={styles.routeCard} aria-labelledby="diary-route">
      {children}
    </section>
  ) : (
    <Card className={styles.routeCard} labelledBy="diary-route">
      {children}
    </Card>
  );
}

export function PhotoRoute({ trip, date, photos, onWriteVisit, onOpenPhotos, inTab = false }: { trip: Trip; date: string; photos: readonly PhotoMeta[]; onWriteVisit: (draft: VisitDraft) => void; onOpenPhotos: (ids: string[], index: number) => void; inTab?: boolean }) {
  const { photoMatch } = usePreferences();
  const distanceM = photoMatch?.distanceM;
  const minutes = photoMatch?.minutes;
  const thresholds = useMemo(() => thresholdsFromPreferences({ distanceM, minutes }), [distanceM, minutes]);
  // 흐름은 여행 전체로 한 번: 날짜를 바꾸거나 감상을 쓸 때는 다시 계산하지 않아요(흐름과 상관있는 칸이 바뀔 때만).
  // 사진을 많이 가져오는 동안에는 뒤로 미뤄 화면이 먼저 반응해요.
  const tripKey = flowTripKey(trip);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- tripKey가 흐름에 쓰는 여행 칸의 변화를 대표해요
  const flowTrip = useMemo(() => trip, [tripKey]);
  const deferredPhotos = useDeferredValue(photos);
  const flow = useMemo(() => diaryFlow(flowTrip, deferredPhotos, thresholds), [flowTrip, deferredPhotos, thresholds]);
  const day = useMemo(() => routeDay(flow, trip, deferredPhotos, date), [flow, trip, deferredPhotos, date]);
  const [selected, setSelected] = useState<string | null>(null);
  const [naming, setNaming] = useState<StopNameTarget | null>(null);
  /** 직접 그리기(suggested 없음) / 자동 그리기(제안으로 채움) 창 */
  const [drawing, setDrawing] = useState<{ suggested?: AutoPins } | null>(null);
  // 그 날 EXIF 위치가 없는 사진 (이미 그린 사진도 고치거나 되돌릴 수 있게 함께)
  const targets = useMemo(() => photos.filter((photo) => photo.date === date && lacksGps(photo)), [photos, date]);
  const dayPhotos = useMemo(() => photos.filter((photo) => photo.date === date), [photos, date]);
  const spots = useMemo(() => photoSpots(dayPhotos, trip.timezone), [dayPhotos, trip.timezone]);
  const auto = useAutoDraw({ trip, date, targets, dayPhotos, onReady: (suggested) => setDrawing({ suggested }) });
  const startDate = trip.startDate;
  const board = useMemo(() => {
    const items = day?.stops ?? [];
    const stops: BoardStop[] = items.map((item) => ({ id: item.stop.id, name: item.name, time: item.time, photoCount: item.stop.photoIds.length, lodging: item.lodging, day: date, ...boardDayLabel(startDate, date) }));
    // 다이어리는 한 날만 보여서 날이 바뀌는 구간이 없어요
    const moves: (BoardMove | undefined)[] = items.slice(1).map((item) => boardMove(item.move, false));
    return { stops, moves };
  }, [day, date, startDate]);

  const drawTools =
    targets.length > 0 ? (
      <>
        <div className={styles.routeDraw}>
          <Button size="sm" variant="quiet" icon={Route} disabled={!!auto.comparing} onClick={() => setDrawing({})} aria-label={`위치 없는 사진 ${targets.length}장 직접 그리기`}>
            직접 그리기
          </Button>
          <Button size="sm" variant="quiet" icon={Wand2} disabled={!!auto.comparing} onClick={auto.start} aria-label={`위치 없는 사진 ${targets.length}장 자동 그리기`}>
            자동 그리기
          </Button>
        </div>
        {auto.comparing ? (
          <>
            <p className={styles.routeNote}>
              비슷한 사진끼리 살펴보는 중이에요… {auto.comparing.done} / {auto.comparing.total}
            </p>
            <p className="sr-only" aria-live="polite">
              비슷한 사진끼리 살펴보는 중 {progressStep(auto.comparing.done, auto.comparing.total)}%
            </p>
          </>
        ) : null}
        {drawing ? <RouteDrawDialog trip={trip} date={date} targets={targets} spots={spots} suggested={drawing.suggested} onClose={() => setDrawing(null)} /> : null}
      </>
    ) : null;

  if (!day) {
    const withoutGps = targets.length;
    if (withoutGps > 0) {
      return (
        <RouteBox inTab={inTab}>
          <CardHead id="diary-route" icon={Footprints} title="사진 동선" level={2} />
          <p className={styles.summaryLine}>이 날 사진 {withoutGps}장에 위치 정보가 없어요. 촬영 시각이 없어도 괜찮아요. 직접 그리기로 찍은 곳을 고르거나, 자동 그리기로 올린 순서와 비슷한 사진, 그 날 일정에 맞춰 그릴 수 있어요.</p>
          {drawTools}
        </RouteBox>
      );
    }
    // 사진이 없어도 칸은 늘 보여요(오른쪽 칸·폰 탭 모두, 사용자 요청 2026-12-12): 무엇이 있으면 그려지는지 알려요
    return (
      <RouteBox inTab={inTab}>
        <CardHead id="diary-route" icon={Footprints} title="사진 동선" level={2} />
        <p className={styles.summaryLine}>이 날 사진이 아직 없어요. 사진을 가져오면 머문 곳이 시간순으로 그려져요.</p>
      </RouteBox>
    );
  }
  // 머문 곳의 사진: 대표 사진을 맨 위로, 나머지는 찍은 순서대로 (그림 지도에서 겹겹이 쌓아 넘겨 봐요)
  const photosOf = new Map(day.stops.map((item) => [item.stop.id, [item.stop.coverPhotoId, ...item.stop.photoIds.filter((id) => id !== item.stop.coverPhotoId)].filter((id): id is string => Boolean(id))]));
  /** 머문 곳의 방문 기록 창: 이미 남긴 기록이면 그 기록 고치기, 아니면 시각·장소를 채운 새 기록 */
  const openStopVisit = (item: RouteStop) => {
    const visit = item.visitId ? trip.visits.find((entry) => entry.id === item.visitId) : undefined;
    if (visit) {
      onWriteVisit({ id: visit.id, date: visit.date, title: visit.title, time: visit.time, placeId: visit.placeId, memo: visit.memo, ...(visit.scheduleItemId ? { scheduleItemId: visit.scheduleItemId } : {}) });
      return;
    }
    onWriteVisit({ date, title: item.placeId ? item.name : '', time: item.stop.start, placeId: item.placeId, memo: '' });
  };
  return (
    <RouteBox inTab={inTab}>
      <CardHead id="diary-route" icon={Footprints} title="사진 동선" level={2} right={<Chip>{day.stops.length}곳</Chip>} />
      {/* 그림 여행 지도: 머문 곳마다 대표 사진을 폴라로이드로 시간순 보드게임 길에 놓아요. 사진을 누르면 아래 목록에서 그곳을 짚어요 */}
      <TravelBoardMap
        className={styles.routeFlowMap}
        stops={board.stops}
        moves={board.moves}
        seed={trip.id}
        label={`${formatMonthDayWeek(date)} 사진 동선 지도`}
        selectHint="방문 기록 열기"
        selectedId={selected}
        onSelect={(id) => {
          setSelected(id);
          // 사진을 누르면 그곳의 방문 기록 창을 열어요(있으면 고치기, 없으면 새로 남기기). 목록의 그곳도 함께 짚어요.
          const item = day.stops.find((entry) => entry.stop.id === id);
          if (item) openStopVisit(item);
        }}
        stackPhotos
        renderPhoto={(stop, index) => {
          const list = photosOf.get(stop.id) ?? [];
          const id = list[index] ?? list[0] ?? stop.id;
          return <Cover src={`photo:${id}`} seed={id} variant="thumb" alt="" />;
        }}
      />
      <ol className={styles.routeList}>
        {day.stops.map((item, index) => (
          <li key={item.stop.id} id={`diary-route-${item.stop.id}`} tabIndex={-1} className={cx(styles.routeStop, selected === item.stop.id && styles.routeStopOn)}>
            {item.move ? (
              <p className={styles.routeMove}>
                <Icon icon={item.move.flight ? Plane : ChevronDown} size={13} />
                {item.move.text}
              </p>
            ) : null}
            {/* "21:40 – 다음 날 00:30"은 줄을 " – "에서만 바꿔요 */}
            <span className={styles.routeTime}>
              {item.time.split(' – ').map((part, at) => (
                <span key={part} className={styles.routeTimePart}>
                  {at > 0 ? `– ${part}` : part}
                </span>
              ))}
            </span>
            <div className={styles.routeBody}>
              {item.placeId ? (
                <button type="button" className={styles.routeName} onClick={() => onOpenPhotos(item.stop.photoIds, 0)} aria-label={`${item.name}${item.lodging ? ' 숙소(추정)' : ''}${item.drawn ? ` ${drawnLabel(item.drawn)}` : ''} 사진 ${item.stop.photoIds.length}장 보기`}>
                  <Icon icon={item.lodging ? BedDouble : MapPin} size={13} />
                  {item.name}
                  {item.lodging ? <span className={styles.routeLodging}>· 숙소(추정)</span> : null}
                  {item.drawn ? <span className={styles.routeDrawn}>· {drawnLabel(item.drawn)}</span> : null}
                  <span className={styles.routeMeta}>
                    · 사진 {item.stop.photoIds.length}장{item.meters !== undefined ? ` · ${item.meters}m 안` : ''}
                  </span>
                </button>
              ) : (
                // 이름 없는 곳: 이름을 누르면 이름 정하기, 사진 수를 누르면 사진 보기
                <span className={styles.routeNameRow}>
                  <button
                    type="button"
                    className={cx(styles.routeName, styles.routeNameEmpty)}
                    onClick={() => setNaming({ photoIds: item.stop.photoIds, lat: item.stop.lat, lng: item.stop.lng, time: item.time, ...(item.stop.approx ? { approx: true } : {}) })}
                    aria-label={`${index + 1}번째 머문 곳 이름 정하기${item.lodging ? ' (숙소 추정)' : ''}`}
                  >
                    <Icon icon={item.lodging ? BedDouble : MapPin} size={13} />
                    <span className={styles.routeNameText}>{item.name}</span>
                    <Icon icon={PenLine} size={12} />
                    {item.lodging ? <span className={styles.routeLodging}>· 숙소(추정)</span> : null}
                  </button>
                  <button type="button" className={cx(styles.routeName, styles.routeMeta)} onClick={() => onOpenPhotos(item.stop.photoIds, 0)} aria-label={`${index + 1}번째 머문 곳 사진 ${item.stop.photoIds.length}장 보기`}>
                    <Icon icon={Images} size={13} />
                    사진 {item.stop.photoIds.length}장
                  </button>
                </span>
              )}
              {item.recorded ? (
                <Button size="sm" variant="quiet" icon={Check} className={styles.routeDone} onClick={() => openStopVisit(item)} aria-label={item.visitId ? `${index + 1}번째 머문 곳 방문 기록 고치기` : `${index + 1}번째 머문 곳 기록됨, 방문 기록 더 남기기`}>
                  기록됨
                </Button>
              ) : (
                <Button size="sm" variant="quiet" icon={Plus} onClick={() => openStopVisit(item)} aria-label={`${index + 1}번째 머문 곳 방문 기록으로 남기기`}>
                  방문 기록
                </Button>
              )}
            </div>
          </li>
        ))}
      </ol>
      <p className={styles.routeNote}>
        &lsquo;사진으로 흐름 채우기&rsquo;와 같은 규칙으로 사진의 위치·촬영 시각(찍은 곳 현지)을 머문 곳으로 묶었어요. 이동 수단은 거리·시간으로 추정했어요.
        {day.dayOnly > 0 ? ` 위치 없는 사진 ${day.dayOnly}장은 이 날에만 담았어요.` : ''}
        {day.stops.some((item) => item.drawn) ? ' 직접·자동으로 그린 곳은 사진에 위치나 시각이 없어 추정한 거예요.' : ''}
      </p>
      {drawTools}
      {naming ? <StopNameDialog trip={trip} stop={naming} photos={photos} onClose={() => setNaming(null)} /> : null}
    </RouteBox>
  );
}

/**
 * 자동 그리기: 촬영 시각이 없는 사진은 저장해 둔 작은 사진으로 비슷한지 본 뒤(기기 안에서만) 제안을 만들어요.
 * 모두 시각을 알면 바로 제안해요. 날을 옮기거나 화면을 닫으면 그만둬요.
 */
function useAutoDraw({ trip, date, targets, dayPhotos, onReady }: { trip: Trip; date: string; targets: readonly PhotoMeta[]; dayPhotos: readonly PhotoMeta[]; onReady: (pins: AutoPins) => void }): { comparing: { done: number; total: number } | null; start: () => void } {
  const store = useStore();
  const [comparing, setComparing] = useState<{ done: number; total: number } | null>(null);
  const looks = useRef(new Map<string, PhotoLook>());
  const run = useRef(0);
  useEffect(
    () => () => {
      run.current += 1;
      setComparing(null);
    },
    [date, trip.id],
  );
  const start = () => {
    const id = (run.current += 1);
    const finish = () => onReady(autoRoutePins(targets, trip, date, { dayPhotos, looks: looks.current }));
    // 시각 없는 사진과 그 바로 앞뒤 사진만 봐요
    const ordered = [...dayPhotos].sort(importOrder);
    const untimed = (photo: PhotoMeta | undefined) => !!photo && lacksGps(photo) && needsPinTime(photo);
    const todo = ordered.filter((photo, index) => (untimed(photo) || untimed(ordered[index - 1]) || untimed(ordered[index + 1])) && !looks.current.has(photo.id));
    if (todo.length === 0) {
      finish();
      return;
    }
    void (async () => {
      for (const [done, photo] of todo.entries()) {
        setComparing({ done, total: todo.length });
        const blob = await store.getPhotoBlob(photo.id, 'thumb').catch(() => undefined);
        const look = blob ? await photoLook(blob).catch(() => undefined) : undefined;
        if (run.current !== id) return;
        if (look) looks.current.set(photo.id, look);
      }
      setComparing(null);
      finish();
    })();
  };
  return { comparing, start };
}

function drawnLabel(drawn: 'manual' | 'auto'): string {
  return drawn === 'manual' ? '직접 그림' : '자동 그림';
}
