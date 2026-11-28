import { useDeferredValue, useMemo, useState } from 'react';
import { BedDouble, Check, ChevronDown, Footprints, MapPin, Plane, Plus } from 'lucide-react';
import { usePreferences } from '@/data/hooks';
import { formatMonthDayWeek } from '@/domain/date';
import { thresholdsFromPreferences } from '@/domain/photoMatch';
import type { PhotoMeta, Trip } from '@/domain/types';
import { Button, Card, CardHead, Chip, Cover, Icon, cx } from '@/ui';
import { boardDayLabel, boardMove } from '@/features/photoflow/boardMove';
import { type BoardMove, type BoardStop, TravelBoardMap } from '@/ui/TravelBoardMap';
import { diaryFlow, flowTripKey, routeDay } from './diaryFlow';
import type { VisitDraft } from './useDiaryActions';
import styles from './diary.module.css';

/**
 * 사진 동선: "이렇게 다니셨어요" 미리보기와 같은 흐름 엔진으로 여행 사진 전체를 한 번 묶고, 고른 날의 머문 곳을 시간순으로 보여 줘요.
 * 새벽 사진은 전날 밤 끝에("다음 날 01:10"), 이동은 거리·시간으로 추정("약 1.2 km · 15분 · 걸어서(추정)"), 밤·아침이 같은 곳이면 숙소(추정).
 * 한 번 눌러 방문 기록으로 남겨요(시각·장소가 채워진 채로 열려요).
 */
export function PhotoRoute({ trip, date, photos, onWriteVisit, onOpenPhotos }: { trip: Trip; date: string; photos: readonly PhotoMeta[]; onWriteVisit: (draft: VisitDraft) => void; onOpenPhotos: (ids: string[], index: number) => void }) {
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
  const startDate = trip.startDate;
  const board = useMemo(() => {
    const items = day?.stops ?? [];
    const stops: BoardStop[] = items.map((item) => ({ id: item.stop.id, name: item.name, time: item.time, photoCount: item.stop.photoIds.length, lodging: item.lodging, day: date, ...boardDayLabel(startDate, date) }));
    // 다이어리는 한 날만 보여서 날이 바뀌는 구간이 없어요
    const moves: (BoardMove | undefined)[] = items.slice(1).map((item) => boardMove(item.move, false));
    return { stops, moves };
  }, [day, date, startDate]);

  if (!day) {
    const withoutGps = photos.filter((photo) => photo.date === date && (photo.lat === undefined || photo.lng === undefined)).length;
    return withoutGps > 0 ? (
      <Card className={styles.routeCard} labelledBy="diary-route">
        <CardHead id="diary-route" icon={Footprints} title="사진 동선" level={2} />
        <p className={styles.summaryLine}>이 날 사진 {withoutGps}장에 위치 정보가 없어요. 휴대폰 카메라의 위치 태그를 켜고 찍으면 머문 곳이 자동으로 정리돼요.</p>
      </Card>
    ) : null;
  }
  const covers = new Map(day.stops.map((item) => [item.stop.id, item.stop.coverPhotoId]));
  return (
    <Card className={styles.routeCard} labelledBy="diary-route">
      <CardHead id="diary-route" icon={Footprints} title="사진 동선" level={2} right={<Chip>{day.stops.length}곳</Chip>} />
      {/* 그림 여행 지도: 머문 곳마다 대표 사진을 폴라로이드로 시간순 보드게임 길에 놓아요. 사진을 누르면 아래 목록에서 그곳을 짚어요 */}
      <TravelBoardMap
        className={styles.routeFlowMap}
        stops={board.stops}
        moves={board.moves}
        seed={trip.id}
        label={`${formatMonthDayWeek(date)} 사진 동선 지도`}
        selectedId={selected}
        onSelect={(id) => {
          setSelected(id);
          // 미리보기처럼 아래 목록의 그곳으로 포커스도 옮겨요 (키보드·화면 읽기 프로그램이 따라가요)
          const element = document.getElementById(`diary-route-${id}`);
          element?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
          element?.focus({ preventScroll: true });
        }}
        renderPhoto={(stop) => {
          const cover = covers.get(stop.id) ?? stop.id;
          return <Cover src={`photo:${cover}`} seed={cover} variant="thumb" alt="" />;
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
              <button type="button" className={styles.routeName} onClick={() => onOpenPhotos(item.stop.photoIds, 0)} aria-label={`${item.name}${item.lodging ? ' 숙소(추정)' : ''} 사진 ${item.stop.photoIds.length}장 보기`}>
                <Icon icon={item.lodging ? BedDouble : MapPin} size={13} />
                {item.name}
                {item.lodging ? <span className={styles.routeLodging}>· 숙소(추정)</span> : null}
                <span className={styles.routeMeta}>
                  · 사진 {item.stop.photoIds.length}장{item.meters !== undefined ? ` · ${item.meters}m 안` : ''}
                </span>
              </button>
              {item.recorded ? (
                <span className={styles.routeDone}>
                  <Icon icon={Check} size={13} /> 기록됨
                </span>
              ) : (
                <Button size="sm" variant="quiet" icon={Plus} onClick={() => onWriteVisit({ date, title: item.placeId ? item.name : '', time: item.stop.start, placeId: item.placeId, memo: '' })} aria-label={`${index + 1}번째 머문 곳 방문 기록으로 남기기`}>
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
      </p>
    </Card>
  );
}
