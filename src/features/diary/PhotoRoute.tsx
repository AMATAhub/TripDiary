import { useMemo, useState } from 'react';
import { Check, Footprints, MapPin, Plus } from 'lucide-react';
import { formatMonthDayWeek } from '@/domain/date';
import { STOP_GAP_MIN, STOP_RADIUS_M, photoStops } from '@/domain/photoStops';
import type { PhotoMeta, Trip } from '@/domain/types';
import { Button, Card, CardHead, Chip, Cover, Icon, cx } from '@/ui';
import { PhotoFlowMap } from '@/ui/PhotoFlowMap';
import type { VisitDraft } from './useDiaryActions';
import styles from './diary.module.css';

/**
 * 사진 동선: 그날 사진을 위치·시각으로 묶어 머문 곳을 시간순으로 보여 줘요.
 * 담은 장소 근처면 그 이름으로, 아니면 "이름 없는 곳"으로. 한 번 눌러 방문 기록으로 남겨요(시각·장소가 채워진 채로 열려요).
 */
export function PhotoRoute({ trip, date, photos, onWriteVisit, onOpenPhotos }: { trip: Trip; date: string; photos: readonly PhotoMeta[]; onWriteVisit: (draft: VisitDraft) => void; onOpenPhotos: (ids: string[], index: number) => void }) {
  const stops = useMemo(() => photoStops(trip, date, photos), [trip, date, photos]);
  const [selected, setSelected] = useState<string | null>(null);
  const mapStops = useMemo(
    () => stops.map((stop) => ({ id: stop.photoIds[0] ?? stop.start, lat: stop.lat, lng: stop.lng, label: `${stop.start} ${stop.place?.name ?? '이름 없는 곳'} · 사진 ${stop.photoIds.length}장` })),
    [stops],
  );
  const withoutGps = photos.filter((photo) => photo.date === date && (photo.lat === undefined || photo.lng === undefined)).length;
  if (stops.length === 0) {
    return withoutGps > 0 ? (
      <Card className={styles.routeCard} labelledBy="diary-route">
        <CardHead id="diary-route" icon={Footprints} title="사진 동선" level={2} />
        <p className={styles.summaryLine}>이 날 사진 {withoutGps}장에 위치 정보가 없어요. 휴대폰 카메라의 위치 태그를 켜고 찍으면 머문 곳이 자동으로 정리돼요.</p>
      </Card>
    ) : null;
  }
  return (
    <Card className={styles.routeCard} labelledBy="diary-route">
      <CardHead id="diary-route" icon={Footprints} title="사진 동선" level={2} right={<Chip>{stops.length}곳</Chip>} />
      {/* 흐름 지도: 머문 곳마다 대표 사진을 위치에 놓고 시간순 점선으로 이어요. 사진을 누르면 아래 목록에서 그곳을 짚어요 */}
      <PhotoFlowMap
        className={styles.routeFlowMap}
        stops={mapStops}
        label={`${formatMonthDayWeek(date)} 사진 동선 지도`}
        selectedId={selected}
        onSelect={(id) => {
          setSelected(id);
          document.getElementById(`diary-route-${id}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        }}
        renderThumb={(stop) => <Cover src={`photo:${stop.id}`} seed={stop.id} variant="thumb" alt="" />}
      />
      <ol className={styles.routeList}>
        {stops.map((stop, index) => (
          <li key={`${stop.start}-${stop.photoIds[0]}`} id={`diary-route-${stop.photoIds[0] ?? stop.start}`} className={cx(styles.routeStop, selected === (stop.photoIds[0] ?? stop.start) && styles.routeStopOn)}>
            <span className={styles.routeTime}>
              {stop.start}
              {stop.end !== stop.start ? `–${stop.end}` : ''}
            </span>
            <div className={styles.routeBody}>
              <button type="button" className={styles.routeName} onClick={() => onOpenPhotos(stop.photoIds, 0)} aria-label={`${stop.place?.name ?? '이름 없는 곳'} 사진 ${stop.photoIds.length}장 보기`}>
                <Icon icon={MapPin} size={13} />
                {stop.place ? stop.place.name : '이름 없는 곳'}
                <span className={styles.routeMeta}>
                  · 사진 {stop.photoIds.length}장{stop.place ? ` · ${stop.place.meters}m 안` : ''}
                  {stop.fromPrevKm !== undefined && stop.fromPrevKm >= 0.3 ? ` · 앞에서 ${stop.fromPrevKm}km` : ''}
                </span>
              </button>
              {stop.recorded ? (
                <span className={styles.routeDone}>
                  <Icon icon={Check} size={13} /> 기록됨
                </span>
              ) : (
                <Button size="sm" variant="quiet" icon={Plus} onClick={() => onWriteVisit({ date, title: stop.place?.name ?? '', time: stop.start, placeId: stop.place?.id, memo: '' })} aria-label={`${index + 1}번째 머문 곳 방문 기록으로 남기기`}>
                  방문 기록
                </Button>
              )}
            </div>
          </li>
        ))}
      </ol>
      <p className={styles.routeNote}>사진의 위치·촬영 시각(현지)으로 {STOP_RADIUS_M}m·{STOP_GAP_MIN}분 안을 한 곳으로 묶었어요.{withoutGps > 0 ? ` 위치 없는 사진 ${withoutGps}장은 앞뒤 시각으로 붙였어요.` : ''}</p>
    </Card>
  );
}
