import { type MutableRefObject, useLayoutEffect, useRef, useState } from 'react';
import { CalendarPlus, ChevronDown, CornerUpRight, Repeat2, EyeOff, Lock, MapPin, Trash2, TriangleAlert } from 'lucide-react';
import { type LocalDate, eachDate, formatMonthDay, parseDate, weekdayKo, formatDayNumber } from '@/domain/date';
import { fieldPath } from '@/data/hooks';
import { type StayDates, isFramePlace, stayDatesOf, stayRoleOf } from '@/domain/dayPlan';
import { FAR_PLACE_CHIP, placesFarFromDestinations } from '@/domain/destinationFit';
import { type UnplacedPlace } from '@/domain/schedule';
import { sortSchedule } from '@/domain/trip';
import type { Place, Trip } from '@/domain/types';
import { PresenceCell, PresenceScope, usePresenceRow } from '@/features/collab-presence';
import { Button, Chip, EmptyState, IconButton, SelectField, TimePicker, cx } from '@/ui';
import { CopyButton } from './CopyButton';
import { DateField, MemoField, NumberDraftField, TextDraftField, TimeField } from './fields';
import { LocalNameLine, PlaceTranslations } from './PlaceTranslations';
import { RenameField } from './RenameField';
import { StayFields, stayError } from './StayFields';
import type { PlanActions } from './usePlanActions';
import styles from './plan.module.css';

interface Props {
  trip: Trip;
  actions: PlanActions;
  selectedId: string | undefined;
  onSelect: (placeId: string) => void;
  defaultDate: LocalDate;
  unplaced: readonly UnplacedPlace[];
  /** 탭을 오갈 때 목록 스크롤 위치를 기억해요 */
  scrollMemo?: MutableRefObject<number>;
}

/** 내가 담은 장소: 체류·우선순위·예약·영업시간(확인)·메모·지우기·일정에 넣기 */
export function SavedPlaces(props: Props) {
  return (
    <PresenceScope tripId={props.trip.id}>
      <SavedPlacesBody {...props} />
    </PresenceScope>
  );
}

/** 같이 쓰는 여행이면 장소 줄·칸에 다른 멤버의 편집 중 표시가 붙어요 (위 PresenceScope 안) */
function SavedPlacesBody({ trip, actions, selectedId, onSelect, defaultDate, unplaced, scrollMemo }: Props) {
  const listRef = useRef<HTMLUListElement>(null);
  useLayoutEffect(() => {
    if (listRef.current && scrollMemo) listRef.current.scrollTop = scrollMemo.current;
  }, [scrollMemo]);
  // 항공편·빠른 채우기(식사·이동 등)는 일정 뼈대라 담은 장소 목록에서 빼요
  const wishes = trip.places.filter((place) => !isFramePlace(place));
  if (wishes.length === 0) {
    return <EmptyState icon={MapPin} title="첫 장소를 담아 보세요" body="장소를 담으면 날짜와 시간을 직접 정하거나 추천 일정을 만들 수 있어요." />;
  }
  const farIds = new Set(placesFarFromDestinations(trip).map((entry) => entry.place.id));
  return (
    <ul className={styles.savedList} aria-label="담은 장소" ref={listRef} onScroll={(event) => scrollMemo && (scrollMemo.current = event.currentTarget.scrollTop)}>
      {wishes.map((place) => (
        <SavedPlaceCard
          key={place.id}
          trip={trip}
          place={place}
          actions={actions}
          selected={place.id === selectedId}
          onSelect={onSelect}
          defaultDate={defaultDate}
          unplaced={unplaced.find((entry) => entry.placeId === place.id)}
          far={farIds.has(place.id)}
        />
      ))}
    </ul>
  );
}

function SavedPlaceCard({ trip, place, actions, selected, onSelect, defaultDate, unplaced, far }: { trip: Trip; place: Place; actions: PlanActions; selected: boolean; onSelect: (id: string) => void; defaultDate: LocalDate; unplaced?: UnplacedPlace; far: boolean }) {
  const [open, setOpen] = useState(false);
  const [targetDate, setTargetDate] = useState<LocalDate>(defaultDate);
  // 시각을 바꾸는 중인 일정 (칩을 누르면 열려요)
  const [editing, setEditing] = useState<{ id: string; start: string } | null>(null);
  // 숙소의 체크인·체크아웃 칩을 누르면: 날짜와 시각을 함께 고쳐요 (체크아웃 날짜를 잘못 넣었을 때)
  const [stayEdit, setStayEdit] = useState<StayDates | null>(null);
  // 이름을 누르면 그 자리에서 이름을 바꿔요 (지도에서도 이 장소를 골라 줘요)
  const [renaming, setRenaming] = useState(false);
  const stayDates = place.category === '숙소' ? stayDatesOf(trip, place.id) : null;
  const stayEditError = stayEdit ? stayError(stayEdit) : undefined;
  const items = sortSchedule(trip.schedule.filter((item) => item.placeId === place.id));
  const hasHours = !!place.openTime && !!place.closeTime;
  const reserved = place.reservedDate || place.reservedTime;
  const detailsId = `place-details-${place.id}`;
  const dates = eachDate(trip.startDate, trip.endDate);
  const date = dates.includes(targetDate) ? targetDate : (dates[0] ?? trip.startDate);
  // 이미 일정에 있는 장소: 어디에 있는지 보여 주고 '옮기기'(기존 일정의 날짜 변경)와 '한 번 더 넣기'(다시 들르기)를 나눠요
  const first = items[0];
  const slot = (value: { date: LocalDate; start: string }) => {
    const { m, d } = parseDate(value.date);
    return `${m}/${d} ${value.start}`;
  };
  const editingItem = editing ? items.find((item) => item.id === editing.id) : undefined;
  const where = first ? `${slot(first)}${items.length > 1 ? ` 외 ${items.length - 1}` : ''}` : '';
  // 접혀 있으면 이 장소 칸을 고치는 사람을 줄에, 펼쳐 있으면 그 칸에 표시해요
  const presence = usePresenceRow<HTMLLIElement>(fieldPath('places', place.id));
  const path = (field: string) => fieldPath('places', place.id, field);

  return (
    <li ref={presence.ref} id={`place-${place.id}`} className={cx(styles.savedCard, selected && styles.savedCardSelected, presence.className)} style={presence.style} {...presence.props}>
      <div className={styles.savedHead}>
        {renaming ? (
          <span className={styles.savedRename}>
            <RenameField
              value={place.name}
              label={`${place.name} 이름`}
              presencePath={path('name')}
              onSave={(name) => {
                actions.updatePlace(place.id, { name });
                setRenaming(false);
              }}
              onCancel={() => setRenaming(false)}
            />
          </span>
        ) : (
          <button
            type="button"
            className={styles.savedName}
            onClick={() => {
              onSelect(place.id);
              setRenaming(true);
            }}
            aria-pressed={selected}
            aria-description="눌러서 이름 바꾸기"
            title="눌러서 이름 바꾸기"
          >
            <span className={styles.priorityDot} data-priority={place.priority} aria-hidden="true" />
            <span>{place.name}</span>
          </button>
        )}
        <IconButton icon={ChevronDown} size="sm" variant="bare" label={open ? `${place.name} 접기` : `${place.name} 자세히`} aria-expanded={open} aria-controls={detailsId} className={cx(styles.chevron, open && styles.chevronOpen)} onClick={() => setOpen((value) => !value)} />
        <IconButton icon={Trash2} size="sm" variant="bare" label={`${place.name} 지우기`} onClick={() => actions.removePlace(place.id)} />
      </div>
      <LocalNameLine local={place.local} />
      <div className={styles.savedChips}>
        <Chip>{place.category}</Chip>
        <Chip>{place.stayMinutes}분</Chip>
        {items.length > 0 ? (
          // 일정 시각 칩: 누르면 바로 아래에서 시각을 바꿔요 (분홍 = 고정한 일정)
          items.map((item) => (
            stayDates && item.fixed && stayRoleOf(trip, item) ? (
              <Chip
                key={item.id}
                variant="pink"
                onClick={() => {
                  setEditing(null);
                  setStayEdit(stayEdit ? null : stayDates);
                }}
                pressed={!!stayEdit}
                title="눌러서 체크인·체크아웃 날짜와 시각 바꾸기"
              >
                {formatMonthDay(item.date)} {item.start} {stayRoleOf(trip, item)}
                <span className="sr-only"> 날짜·시각 바꾸기</span>
              </Chip>
            ) : (
              <Chip key={item.id} variant={item.fixed ? 'pink' : 'lime'} onClick={() => { setStayEdit(null); setEditing(editing?.id === item.id ? null : { id: item.id, start: item.start }); }} pressed={editing?.id === item.id} title="눌러서 시각 바꾸기">
                {formatMonthDay(item.date)} {item.start}
                {stayRoleOf(trip, item) ? ` ${stayRoleOf(trip, item)}` : ''}
                <span className="sr-only"> 시각 바꾸기</span>
              </Chip>
            )
          ))
        ) : (
          <Chip variant="dashed">일정 없음</Chip>
        )}
        {reserved ? (
          <Chip variant="pink" icon={Lock}>
            예약 {place.reservedDate ? formatMonthDay(place.reservedDate) : ''} {place.reservedTime ?? ''}
          </Chip>
        ) : null}
        {/* 영업시간은 있을 때만 보여 줘요("확인 안 됨" 문구는 빼요). 확인 표시는 자세히에서 해요. */}
        {hasHours ? (
          <Chip variant="light">
            {place.openTime}–{place.closeTime}
            {place.hoursVerified ? ' · 확인함' : ''}
          </Chip>
        ) : null}
        {place.shareExclude ? (
          <Chip variant="dashed" icon={EyeOff}>
            공유 제외
          </Chip>
        ) : null}
        {far ? (
          <Chip variant="warn" icon={TriangleAlert} title="이 여행의 여행지에서 80km 넘게 떨어져 있어요">
            {FAR_PLACE_CHIP}
          </Chip>
        ) : null}
        {place.source === 'sample' ? <Chip variant="warn">샘플 정보</Chip> : null}
        {place.lat === undefined ? <Chip variant="dashed">좌표 없음</Chip> : null}
      </div>
      {editingItem && editing ? (
        <div className={styles.savedTimeEdit}>
          <TimePicker
            label={`${formatMonthDay(editingItem.date)} ${place.name} 시작 시각`}
            value={editing.start}
            onChange={(start) => setEditing({ ...editing, start })}
            onDone={() => {
              if (editing.start !== editingItem.start) actions.setTime(editingItem.id, { start: editing.start });
              setEditing(null);
            }}
            defaultOpen
          />
        </div>
      ) : null}
      {stayEdit ? (
        <div className={styles.savedStayEdit} role="group" aria-label={`${place.name} 체크인·체크아웃 바꾸기`}>
          <StayFields trip={trip} value={stayEdit} onChange={setStayEdit} placeId={place.id} />
          <div className={styles.frameStayActions}>
            <Button size="sm" variant="quiet" onClick={() => setStayEdit(null)}>
              취소
            </Button>
            <Button
              size="sm"
              variant="primary"
              disabled={!!stayEditError}
              onClick={() => {
                actions.addStay(place.id, stayEdit);
                setStayEdit(null);
              }}
            >
              저장
            </Button>
          </div>
        </div>
      ) : null}
      {unplaced ? <p className={styles.unplacedInline}>{unplaced.message}</p> : null}
      {first ? <p className={styles.fineNote}>이미 일정에 있어요: {where}</p> : null}
      <div className={styles.savedQuick}>
        <SelectField
          label={`${place.name} 넣을 날짜`}
          hideLabel
          value={date}
          onChange={setTargetDate}
          options={dates.map((value, index) => ({ value, label: `${formatDayNumber(index + 1)} · ${formatMonthDay(value)} ${weekdayKo(value)}` }))}
          className={styles.quickSelect}
        />
        {first ? (
          <>
            <Button size="sm" icon={CornerUpRight} disabled={first.date === date} aria-label={`${place.name} ${slot(first)} 일정을 선택한 날짜로 옮기기`} onClick={() => actions.moveToDate(first.id, date)}>
              옮기기
            </Button>
            <Button size="sm" variant="quiet" icon={Repeat2} aria-label={`${place.name} 선택한 날짜에 한 번 더 넣기`} onClick={() => actions.addToSchedule(place.id, date)}>
              한 번 더 넣기
            </Button>
          </>
        ) : (
          <Button size="sm" icon={CalendarPlus} onClick={() => actions.addToSchedule(place.id, date)}>
            일정에 넣기
          </Button>
        )}
      </div>
      {open ? (
        <div id={detailsId} className={styles.savedDetails}>
          <div className={styles.fieldRow}>
            <PresenceCell path={path('stayMinutes')}>
              <NumberDraftField label="머무는 시간" suffix="분" value={place.stayMinutes} min={10} max={720} step={10} onCommit={(value) => actions.updatePlace(place.id, { stayMinutes: value })} />
            </PresenceCell>
          </div>
          <fieldset className={styles.fieldset}>
            <legend>예약</legend>
            <div className={styles.fieldRow}>
              <PresenceCell path={path('reservedDate')}>
                <DateField label="예약 날짜" value={place.reservedDate} min={trip.startDate} max={trip.endDate} onCommit={(value) => actions.updatePlace(place.id, { reservedDate: value })} />
              </PresenceCell>
              <PresenceCell path={path('reservedTime')}>
                <TimeField label="예약 시각" value={place.reservedTime} onCommit={(value) => actions.updatePlace(place.id, { reservedTime: value })} />
              </PresenceCell>
            </div>
            <p className={styles.fineNote}>예약 시각은 추천이 옮기지 않아요.</p>
          </fieldset>
          <fieldset className={styles.fieldset}>
            <legend>영업시간 (여행지 현지 시각)</legend>
            <div className={styles.fieldRow}>
              <PresenceCell path={path('openTime')}>
                <TimeField label="여는 시각" value={place.openTime} onCommit={(value) => actions.updatePlace(place.id, { openTime: value, hoursVerified: false })} />
              </PresenceCell>
              <PresenceCell path={path('closeTime')}>
                <TimeField label="닫는 시각" value={place.closeTime} onCommit={(value) => actions.updatePlace(place.id, { closeTime: value, hoursVerified: false })} />
              </PresenceCell>
            </div>
            <div className={styles.verifyRow}>
              <Chip variant={place.hoursVerified ? 'pink' : 'light'} onClick={() => actions.updatePlace(place.id, { hoursVerified: !place.hoursVerified })} pressed={place.hoursVerified} disabled={!hasHours}>
                {place.hoursVerified ? '확인했어요' : '영업시간을 확인했어요'}
              </Chip>
              <span className={styles.fineNote}>{hasHours ? (place.hoursVerified ? '직접 확인한 영업시간이에요.' : '확인 안 된 영업시간은 "확인 필요"로만 알려요.') : '영업시간을 넣으면 확인 표시를 할 수 있어요.'}</span>
            </div>
          </fieldset>
          <fieldset className={styles.fieldset}>
            <legend>공유</legend>
            <div className={styles.verifyRow}>
              <Chip icon={EyeOff} selected={!!place.shareExclude} pressed={!!place.shareExclude} onClick={() => actions.updatePlace(place.id, { shareExclude: !place.shareExclude })}>
                공유에서 빼기
              </Chip>
              <span className={styles.fineNote}>
                {place.shareExclude
                  ? '켜져 있어요. 일정을 공유할 때 이 장소와 그 일정은 빠져요.'
                  : place.category === '숙소'
                    ? '숙소는 켜지 않아도 공유 일정에 들어가지 않아요.'
                    : '집·숙소처럼 알리고 싶지 않은 곳이면 켜 주세요.'}
              </span>
            </div>
          </fieldset>
          <div className={styles.copyRow}>
            <PresenceCell path={path('address')} className={styles.geoName}>
              <TextDraftField label={place.category === '숙소' ? '숙소 주소' : '주소'} value={place.address} maxLength={200} onCommit={(value) => actions.updatePlace(place.id, { address: value })} />
            </PresenceCell>
            {place.address ? <CopyButton text={place.address} what={place.category === '숙소' ? '숙소 주소' : '주소'} className={styles.copyInline} /> : null}
          </div>
          <PresenceCell path={path('note')}>
            <MemoField label="메모" value={place.note} onCommit={(value) => actions.updatePlace(place.id, { note: value })} />
          </PresenceCell>
          <PlaceTranslations trip={trip} place={place} actions={actions} />
        </div>
      ) : null}
      {presence.overlay}
      {presence.description}
    </li>
  );
}
