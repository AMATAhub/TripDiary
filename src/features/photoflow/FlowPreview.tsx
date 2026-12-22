import { useId, useMemo, useState } from 'react';
import { BedDouble, ChevronDown, Merge, MapPin, Plane, Scissors } from 'lucide-react';
import { type LocalDate, formatDayNumber, formatMonthDayWeek } from '@/domain/date';
import type { FlowDay, FlowMove, FlowStop, TripFlow } from '@/domain/photoFlow';
import { haversineKm } from '@/domain/geo';
import type { Trip } from '@/domain/types';
import { Button, Chip, Icon, SelectField, cx } from '@/ui';
import { type BoardMove, type BoardStop, TravelBoardMap } from '@/ui/TravelBoardMap';
import { boardDayLabel, boardMove } from './boardMove';
import { type EditedFlow, type FlowOp, defaultVisit, moveText, placeLinked, stopKey, stopLabel, stopTimeText } from './flowEdit';
import { dayTimeline, timeOnlyGroups, untimedDayOnly } from './timeOnly';
import styles from './photoflow.module.css';

const STRIP_MAX = 8;
const ALL_DAYS = 'all';

export interface PreviewProps {
  edited: EditedFlow;
  trip: Trip | null;
  /** 1일 차 계산 기준 (새 여행이면 제안한 첫날) */
  firstDate: LocalDate;
  /** 담을 수 있는 날 (다른 날로 옮기기) */
  dates: readonly LocalDate[];
  thumbs: ReadonlyMap<string, string>;
  visits: Readonly<Record<string, boolean>>;
  onVisit: (key: string, value: boolean) => void;
  onOp: (op: FlowOp) => void;
  /** 이 날만 보여 줘요 (오늘 사진 정리) */
  onlyDate?: LocalDate;
}

export function FlowThumb({ url }: { url: string | undefined }) {
  return url ? <img src={url} alt="" decoding="async" /> : <span className={styles.thumbEmpty} />;
}

const dayNumber = (firstDate: LocalDate, date: LocalDate) => {
  const days = Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${firstDate}T00:00:00Z`)) / 86_400_000) + 1;
  return days >= 1 ? days : null;
};

export function dayTitle(firstDate: LocalDate, date: LocalDate): string {
  const number = dayNumber(firstDate, date);
  return `${number ? `${formatDayNumber(number)} · ` : ''}${formatMonthDayWeek(date)}`;
}

function stopName(stop: FlowStop): string {
  return stop.place?.name ?? '이름 없는 곳';
}

export const stopDomId = (stop: FlowStop) => `flow-stop-${stopKey(stop)}`;

/** 흐름 지도: 그날 또는 여행 전체의 머문 곳을 시간순으로 (손그림 보드게임 길, TravelBoardMap) */
function FlowMapCard({ flow, days, firstDate, thumbs, selected, onSelect, mapDay, onMapDay, seed }: { flow: TripFlow; days: readonly FlowDay[]; firstDate: LocalDate; thumbs: ReadonlyMap<string, string>; selected: string | null; onSelect: (stop: FlowStop) => void; mapDay: string; onMapDay: (value: string) => void; seed: string }) {
  const titleId = useId();
  const shown = mapDay === ALL_DAYS ? days : days.filter((day) => day.date === mapDay);
  const stops = shown.flatMap((day) => day.stops);
  const byId = new Map(stops.map((stop) => [stop.id, stop]));
  const moves = new Map<string, FlowMove>(shown.flatMap((day) => day.moves.map((move) => [`${move.fromStopId}>${move.toStopId}`, move] as const)));
  const boardStops: BoardStop[] = stops.map((stop) => ({
    id: stop.id,
    name: stopName(stop),
    time: stopTimeText(stop, flow),
    ...(mapDay === ALL_DAYS ? { date: formatMonthDayWeek(stop.date) } : {}),
    photoCount: stop.photoIds.length,
    lodging: stop.kind === 'lodging',
    day: stop.date,
    ...boardDayLabel(firstDate, stop.date),
  }));
  const boardMoves: (BoardMove | undefined)[] = stops.slice(1).map((stop, index) => {
    const from = stops[index] as FlowStop;
    return boardMove(moves.get(`${from.id}>${stop.id}`), from.date !== stop.date, from.approx || stop.approx ? undefined : { from, to: stop });
  });
  const options = [{ value: ALL_DAYS, label: '여행 전체' }, ...days.map((day) => ({ value: day.date, label: dayTitle(firstDate, day.date) }))];
  const label = mapDay === ALL_DAYS ? '여행 전체 흐름 지도' : `${formatMonthDayWeek(mapDay)} 흐름 지도`;
  return (
    <section className={styles.mapCard} aria-labelledby={titleId} id="flow-map">
      <div className={styles.mapHead}>
        <h3 className={styles.sectionTitle} id={titleId}>
          여행 흐름 지도
        </h3>
        {days.length > 1 ? <SelectField label="지도에 보일 날" hideLabel value={mapDay} options={options} onChange={onMapDay} className={styles.mapSelect} /> : null}
      </div>
      <TravelBoardMap
        stops={boardStops}
        moves={boardMoves}
        label={label}
        seed={seed}
        selectedId={selected}
        onSelect={(id) => {
          const stop = byId.get(id);
          if (stop) onSelect(stop);
        }}
        stackPhotos
        renderPhoto={(item, index) => {
          const stop = byId.get(item.id);
          // 대표 사진을 맨 위로, 나머지는 찍은 순서대로
          const list = stop ? [stop.coverPhotoId, ...stop.photoIds.filter((id) => id !== stop.coverPhotoId)] : [];
          return <FlowThumb url={thumbs.get(list[index] ?? list[0] ?? '')} />;
        }}
      />
    </section>
  );
}

function PhotoStrip({ ids, thumbs, label }: { ids: readonly string[]; thumbs: ReadonlyMap<string, string>; label: string }) {
  const shown = ids.slice(0, STRIP_MAX);
  return (
    <ul className={styles.strip} aria-label={label}>
      {shown.map((id) => (
        <li key={id} className={styles.stripItem}>
          <FlowThumb url={thumbs.get(id)} />
        </li>
      ))}
      {ids.length > shown.length ? <li className={styles.stripMore}>+{ids.length - shown.length}</li> : null}
    </ul>
  );
}

function placeOptions(trip: Trip | null, stop: FlowStop) {
  const places = (trip?.places ?? [])
    // 위치를 모르는 곳은 거리를 지어내지 않아요
    .map((place) => ({ place, meters: !stop.approx && place.lat !== undefined && place.lng !== undefined ? Math.round(haversineKm(stop, { lat: place.lat, lng: place.lng }) * 1000) : undefined }))
    .sort((a, b) => (a.meters ?? Infinity) - (b.meters ?? Infinity));
  return {
    options: [{ value: '', label: '이름 없는 곳' }, ...places.map(({ place, meters }) => ({ value: place.id, label: meters !== undefined ? `${place.name} · ${meters >= 1000 ? `${Math.round(meters / 100) / 10}km` : `${meters}m`}` : place.name }))],
    pick: (id: string) => {
      const found = places.find((item) => item.place.id === id);
      return found ? { id: found.place.id, name: found.place.name, meters: found.meters ?? 0 } : null;
    },
  };
}

function StopEditor({ stop, index, day, trip, dates, firstDate, thumbs, onOp }: { stop: FlowStop; index: number; day: FlowDay; trip: Trip | null; dates: readonly LocalDate[]; firstDate: LocalDate; thumbs: ReadonlyMap<string, string>; onOp: (op: FlowOp) => void }) {
  const key = stopKey(stop);
  const places = placeOptions(trip, stop);
  const dateOptions = dates.map((date) => ({ value: date, label: dayTitle(firstDate, date) }));
  return (
    <div className={styles.editor}>
      {trip && trip.places.length > 0 ? (
        <SelectField label="장소" value={stop.place?.id ?? ''} options={places.options} onChange={(value) => onOp({ kind: 'place', photoId: key, place: places.pick(value) })} />
      ) : null}
      {stop.place && !trip?.places.some((place) => place.id === stop.place?.id) ? (
        <Button size="sm" variant="quiet" onClick={() => onOp({ kind: 'place', photoId: key, place: null })}>
          장소 지우기
        </Button>
      ) : null}
      {dateOptions.length > 1 ? <SelectField label="날짜" value={day.date} options={dateOptions} onChange={(value) => onOp({ kind: 'move-stop', photoId: key, date: value })} /> : null}
      {index > 0 ? (
        <Button size="sm" icon={Merge} onClick={() => onOp({ kind: 'merge', photoId: key })}>
          앞 머문 곳과 합치기
        </Button>
      ) : null}
      {stop.photoIds.length > 1 ? (
        <div className={styles.splitBox}>
          <p className={styles.small}>
            <Icon icon={Scissors} size={13} /> 나눌 사진을 눌러요. 그 사진부터 새 머문 곳이 돼요.
          </p>
          <ul className={styles.strip} aria-label="여기서 나누기">
            {stop.photoIds.slice(1, 13).map((id, at) => (
              <li key={id} className={styles.stripItem}>
                <button type="button" className={styles.splitThumb} onClick={() => onOp({ kind: 'split', photoId: id })} aria-label={`${at + 2}번째 사진부터 나누기`}>
                  <FlowThumb url={thumbs.get(id)} />
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

function StopCard({ stop, index, day, move, props, selected, onShowOnMap, picking }: { stop: FlowStop; index: number; day: FlowDay; move: FlowMove | undefined; props: PreviewProps; selected: boolean; onShowOnMap: (stop: FlowStop) => void; /** 여러 곳 합치기로 고르는 중 */ picking?: { on: boolean; toggle: () => void } }) {
  const [reasonsOpen, setReasonsOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const reasonsId = useId();
  const editId = useId();
  const nameId = useId();
  const key = stopKey(stop);
  const linked = placeLinked(stop, props.edited);
  const visit = props.visits[key] ?? defaultVisit(stop);
  const userPlaced = props.edited.userPlaced.has(stop.id);
  return (
    <li id={stopDomId(stop)} className={cx(styles.stop, selected && styles.stopSelected)} tabIndex={-1}>
      {move ? (
        <p className={styles.move}>
          <Icon icon={move.mode === 'flight' ? Plane : ChevronDown} size={13} />
          {moveText(move)}
        </p>
      ) : null}
      <div className={styles.stopHead}>
        <span className={styles.stopTime}>{stopTimeText(stop, props.edited.flow)}</span>
        <h4 className={styles.stopName} id={nameId}>
          <span className="sr-only">{index + 1}번째 머문 곳, </span>
          {stop.kind === 'lodging' ? <Icon icon={BedDouble} size={14} /> : <Icon icon={MapPin} size={14} />}
          {stopName(stop)}
          {stop.kind === 'lodging' ? <span className={styles.lodging}> · 숙소(추정)</span> : null}
        </h4>
        {!stop.place ? (
          <button type="button" className={styles.linkish} onClick={() => onShowOnMap(stop)}>
            지도에서 보기
          </button>
        ) : null}
      </div>
      <div className={styles.chips}>
        <Chip variant={stop.confidence === 'high' ? 'pink' : stop.confidence === 'low' ? 'warn' : 'light'} pressed={reasonsOpen} onClick={() => setReasonsOpen((value) => !value)} ariaLabel={`신뢰도: ${stopLabel(stop)} · 근거 ${reasonsOpen ? '접기' : '보기'}`}>
          {stopLabel(stop)}
        </Chip>
        {stop.plan === 'planned' ? <Chip variant="lime">계획대로</Chip> : stop.plan === 'unplanned' ? <Chip variant="dashed">계획 밖</Chip> : null}
        {stop.place && !linked ? <Chip variant="dashed">장소는 확인 뒤 연결해요</Chip> : null}
        {userPlaced ? <Chip>직접 고름</Chip> : null}
        <span className={styles.count}>사진 {stop.photoIds.length}장</span>
      </div>
      {reasonsOpen ? (
        <ul className={styles.reasons} id={reasonsId}>
          {stop.reasons.length > 0 ? stop.reasons.map((reason) => <li key={reason}>{reason}</li>) : <li>근거가 따로 없어요.</li>}
          {stop.place && !stop.approx ? <li>담은 장소 &lsquo;{stop.place.name}&rsquo;에서 {stop.place.meters}m 떨어져 있어요.</li> : null}
        </ul>
      ) : null}
      <PhotoStrip ids={stop.photoIds} thumbs={props.thumbs} label={`${stopName(stop)} 사진`} />
      {picking ? (
        <label className={styles.check}>
          <input type="checkbox" checked={picking.on} onChange={picking.toggle} aria-label={`${index + 1}번째 머문 곳 합치기에 넣기`} />
          합칠 곳으로 고르기
        </label>
      ) : null}
      {picking ? null : (
        <div className={styles.stopTools}>
          <label className={styles.check}>
            <input type="checkbox" checked={visit} onChange={(event) => props.onVisit(key, event.target.checked)} />
            다녀옴으로 남기기
          </label>
          <Button size="sm" variant="quiet" icon={ChevronDown} aria-expanded={editing} aria-controls={editId} onClick={() => setEditing((value) => !value)} className={cx(styles.editToggle, editing && styles.editToggleOpen)}>
            고치기
          </Button>
        </div>
      )}
      <div id={editId} hidden={!editing}>
        {editing ? <StopEditor stop={stop} index={index} day={day} trip={props.trip} dates={props.dates} firstDate={props.firstDate} thumbs={props.thumbs} onOp={props.onOp} /> : null}
      </div>
    </li>
  );
}

function DaySection({ day, props, selected, onShowOnMap, placeNames }: { day: FlowDay; props: PreviewProps; selected: string | null; onShowOnMap: (stop: FlowStop) => void; placeNames: ReadonlyMap<string, string> }) {
  const titleId = useId();
  const count = day.stops.reduce((sum, stop) => sum + stop.photoIds.length, 0) + day.dayOnlyPhotoIds.length;
  const dateOptions = props.dates.map((date) => ({ value: date, label: dayTitle(props.firstDate, date) }));
  const skipped = day.skippedPlaceIds.map((id) => placeNames.get(id)).filter((name): name is string => !!name);
  const flow = props.edited.flow;
  const groups = useMemo(() => timeOnlyGroups(day, flow), [day, flow]);
  const timeline = useMemo(() => dayTimeline(day, flow, groups), [day, flow, groups]);
  const untimed = useMemo(() => untimedDayOnly(day, groups), [day, groups]);
  /** 여러 곳 합치기로 고른 머문 곳 (null이면 고르는 중이 아니에요) */
  const [picked, setPicked] = useState<ReadonlySet<string> | null>(null);
  const pickedAt = picked ? day.stops.flatMap((stop, index) => (picked.has(stopKey(stop)) ? [index] : [])) : [];
  const firstPicked = pickedAt[0];
  const lastPicked = pickedAt.at(-1);
  const range = firstPicked !== undefined && lastPicked !== undefined && lastPicked > firstPicked ? { from: firstPicked, to: lastPicked } : null;
  const toggle = (key: string) =>
    setPicked((current) => {
      const next = new Set(current ?? []);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  return (
    <section className={styles.day} aria-labelledby={titleId}>
      <div className={styles.dayHead}>
        <h3 className={styles.dayTitle} id={titleId}>
          {dayTitle(props.firstDate, day.date)}
        </h3>
        <span className={styles.count}>
          {day.stops.length}곳 · 사진 {count}장
        </span>
      </div>
      {day.stops.length > 1 ? (
        <div className={styles.mergeBar}>
          {picked ? (
            <>
              <p className={styles.small} aria-live="polite">
                {range ? `${range.from + 1}번째부터 ${range.to + 1}번째까지 ${range.to - range.from + 1}곳을 한 곳으로 합쳐요.` : '합칠 첫 곳과 마지막 곳을 골라 주세요. 그 사이 곳도 함께 합쳐요.'}
              </p>
              <div className={styles.mergeButtons}>
                <Button
                  size="sm"
                  icon={Merge}
                  disabled={!range}
                  onClick={() => {
                    if (range) props.onOp({ kind: 'merge-many', photoIds: [day.stops[range.from], day.stops[range.to]].flatMap((stop) => (stop ? [stopKey(stop)] : [])) });
                    setPicked(null);
                  }}
                >
                  합치기
                </Button>
                <Button size="sm" variant="quiet" onClick={() => setPicked(null)}>
                  그만두기
                </Button>
              </div>
            </>
          ) : (
            <Button size="sm" variant="quiet" icon={Merge} onClick={() => setPicked(new Set())} aria-label={`${formatMonthDayWeek(day.date)} 여러 곳 합치기`}>
              여러 곳 합치기
            </Button>
          )}
        </div>
      ) : null}
      {timeline.length > 0 ? (
        <ol className={styles.stops} aria-label={`${formatMonthDayWeek(day.date)} 머문 곳`}>
          {timeline.map((entry) =>
            entry.kind === 'stop' ? (
              <StopCard key={entry.stop.id} stop={entry.stop} index={entry.index} day={day} move={day.moves.find((move) => move.toStopId === entry.stop.id)} props={props} selected={selected === entry.stop.id} onShowOnMap={onShowOnMap} {...(picked ? { picking: { on: picked.has(stopKey(entry.stop)), toggle: () => toggle(stopKey(entry.stop)) } } : {})} />
            ) : (
              // 위치 없는 사진: 장소는 추측하지 않고 촬영 시각 자리에만 놓아요
              <li key={`time-${entry.group.id}`} className={styles.timeOnly}>
                <p className={styles.timeOnlyHead}>
                  <span className={styles.timeOnlyTime}>{entry.group.start === entry.group.end ? entry.group.start : `${entry.group.start}–${entry.group.end}`}</span>
                  <span>위치 없는 사진 {entry.group.photoIds.length}장 · 시각 순서로 놓았어요</span>
                </p>
                <PhotoStrip ids={entry.group.photoIds} thumbs={props.thumbs} label={`${entry.group.start} 위치 없는 사진`} />
              </li>
            ),
          )}
        </ol>
      ) : null}
      {day.dayOnlyPhotoIds.length > 0 ? (
        <div className={styles.dayOnly}>
          <p className={styles.small}>위치 없는 사진 {day.dayOnlyPhotoIds.length}장은 장소 없이 찍은 시각 순서대로 이 날에 담아요</p>
          {untimed.length > 0 ? <PhotoStrip ids={untimed} thumbs={props.thumbs} label={`${formatMonthDayWeek(day.date)} 시각 모르는 사진`} /> : null}
          {dateOptions.length > 1 ? (
            <SelectField label="위치 없는 사진을 담을 날" value={day.date} options={dateOptions} onChange={(value) => props.onOp({ kind: 'move-photos', photoIds: day.dayOnlyPhotoIds, date: value })} className={styles.inlineSelect} />
          ) : null}
        </div>
      ) : null}
      {skipped.length > 0 ? (
        <p className={styles.skipped}>
          <span className={styles.skippedLabel}>들르지 않은 곳</span> {skipped.join(', ')}
        </p>
      ) : null}
    </section>
  );
}

/** "이렇게 다니셨어요": 흐름 지도 + 하루씩 머문 곳·이동 */
export function FlowPreview(props: PreviewProps) {
  const days = useMemo(() => (props.onlyDate ? props.edited.flow.days.filter((day) => day.date === props.onlyDate) : props.edited.flow.days), [props.edited, props.onlyDate]);
  const [selected, setSelected] = useState<string | null>(null);
  const [mapDayChoice, setMapDay] = useState<string>(ALL_DAYS);
  const mapDay = mapDayChoice === ALL_DAYS || days.some((day) => day.date === mapDayChoice) ? (days.length === 1 ? (days[0]?.date ?? ALL_DAYS) : mapDayChoice) : ALL_DAYS;
  const placeNames = useMemo(() => new Map((props.trip?.places ?? []).map((place) => [place.id, place.name])), [props.trip]);

  // 지도에서 사진을 누르면 아래 기록에서 그곳을 보여 주고 포커스를 옮겨요
  const showInTimeline = (stop: FlowStop) => {
    setSelected(stop.id);
    const element = document.getElementById(stopDomId(stop));
    element?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    element?.focus({ preventScroll: true });
  };
  const showOnMap = (stop: FlowStop) => {
    setSelected(stop.id);
    if (mapDay !== ALL_DAYS && mapDay !== stop.date) setMapDay(stop.date);
    const map = document.getElementById('flow-map');
    map?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    // 지도 안의 그 사진 버튼으로 포커스
    requestAnimationFrame(() => map?.querySelector<HTMLButtonElement>('[aria-current="true"]')?.focus({ preventScroll: true }));
  };

  return (
    <div className={styles.preview}>
      <div className={styles.mapCol}>
        <FlowMapCard flow={props.edited.flow} days={days} firstDate={props.firstDate} thumbs={props.thumbs} selected={selected} onSelect={showInTimeline} mapDay={mapDay} onMapDay={setMapDay} seed={props.trip?.id ?? ''} />
      </div>
      <div className={styles.timeline}>
        {days.length === 0 ? <p className={styles.small}>흐름으로 묶을 사진이 없어요. 사진을 다시 골라 주세요.</p> : null}
        {days.map((day) => (
          <DaySection key={day.date} day={day} props={props} selected={selected} onShowOnMap={showOnMap} placeNames={placeNames} />
        ))}
      </div>
    </div>
  );
}
