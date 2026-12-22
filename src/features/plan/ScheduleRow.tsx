import { type PointerEvent as ReactPointerEvent, type KeyboardEvent } from 'react';
import { ChevronRight, GripVertical, Lock, Pin, Plus } from 'lucide-react';
import { formatDuration, timeToMinutes } from '@/domain/date';
import { fieldPath } from '@/data/hooks';
import { stayRoleOf } from '@/domain/dayPlan';
import { type Conflict, displayTravel, travelModes } from '@/domain/schedule';
import type { Place, ScheduleItem, Trip } from '@/domain/types';
import { usePresenceRow } from '@/features/collab-presence';
import { Chip, Cover, Icon, cx } from '@/ui';
import { useFlag, useSkin } from '@/parts';
import type { PlanActions } from './usePlanActions';
import { TRAVEL_MODE_LABEL } from './TravelModes';
import styles from './plan.module.css';

interface Props {
  trip: Trip;
  item: ScheduleItem;
  place: Place | undefined;
  /** 확인할 점(겹침 등). 일정 줄에는 문구를 보여 주지 않아요 — 위 "확인할 점" 칸에서 모아 봐요. */
  conflicts: readonly Conflict[];
  actions: PlanActions;
  selected: boolean;
  onSelect: (placeId: string) => void;
  canUp: boolean;
  canDown: boolean;
  dragging: boolean;
  dropMark: 'before' | 'after' | null;
  dragOffset: number;
  onHandlePointerDown: (event: ReactPointerEvent<HTMLButtonElement>, id: string) => void;
  /** 줄을 누르면 팝업을 열어요(팝업은 ScheduleTab이 그려요: 날짜를 옮겨 줄이 다른 날로 가도 팝업이 그대로 있게) */
  onOpen: (id: string) => void;
  /** 앞 일정과 이 일정 사이에 장소를 넣어요. 없으면 "넣기" 버튼을 두지 않아요(플래그 plan.insertBetween) */
  onInsertBefore?: () => void;
  /** 앞 일정 이름 ("넣기" 버튼을 읽어 줄 때) */
  previousName?: string;
}

/** 화면에 보이는 일정 이름. 숙소 일정은 "선사이드 호텔 체크아웃"처럼 체크인·체크아웃을 붙여요 */
export function scheduleItemName(trip: Trip, item: ScheduleItem, place: Place | undefined): string {
  const role = stayRoleOf(trip, item);
  return place ? (role ? `${place.name} ${role}` : place.name) : '장소 없는 일정';
}

/**
 * 일정 한 줄: 끌어 놓기 손잡이 · 시각 · 이름 · 칩. 줄(손잡이 밖)을 누르면 팝업에서 지도·자세한 정보를 보고 고쳐요
 * (이름·시각·날짜·이동 시간·고정·순서·메모·지우기). 폰에서는 "시간 · 이름" 한 줄 요약만 보여요(CSS).
 */
export function ScheduleRow({ trip, item, place, actions, selected, canUp, canDown, dragging, dropMark, dragOffset, onHandlePointerDown, onOpen, onInsertBefore, previousName }: Props) {
  const name = scheduleItemName(trip, item, place);
  const travel = displayTravel(trip, item);
  const duration = timeToMinutes(item.end) - timeToMinutes(item.start);
  const reserved = !!place && place.reservedDate === item.date && place.reservedTime === item.start;
  // 같이 쓰는 여행: 다른 멤버가 이 일정의 칸(이름·시각)을 고치는 중이면 줄에 표시해요
  const presence = usePresenceRow<HTMLLIElement>(fieldPath('schedule', item.id));
  // 버튼 이름: 보이는 시각·이름을 그대로 담아요(WCAG 2.5.3). 보이는 글자는 aria-hidden으로 두 번 읽지 않게 해요.
  const openLabel = `${item.start}–${item.end} ${name} 자세히 보기·고치기`;
  // 새 UI(플래그 plan.rowPhotos): 큰 시각 · 장소 사진 · 이름과 종류·머무는 시간, 폰에서도 사이에 이동 시간
  // 옛 디자인(계획 머리말 classic)에서는 예전 줄 그대로예요
  const rowPhotosOn = useFlag('plan.rowPhotos');
  const planSkin = useSkin('plan.summary');
  const photos = rowPhotosOn && planSkin === 'tripi';
  const thumb = photos ? <Cover src={place?.image} seed={name} variant="thumb" className={styles.rowThumb} /> : null;

  const travelMinutes = travel?.minutes ?? null;
  // 추정이 고른 수단(걸어서·대중교통 중 빠른 쪽)을 같이 적어요(플래그 plan.travelModes)
  const modesOn = useFlag('plan.travelModes') && planSkin === 'tripi';
  const likely = modesOn && travel?.source === 'estimated' ? travelModes(trip, item)?.likely : undefined;
  const modeText = likely ? `${TRAVEL_MODE_LABEL[likely]} ` : '';
  // 일정 사이 "넣기": 폰·데스크톱 줄이 따로 그려져서 보이는 쪽 하나만 눌려요(CSS)
  const insert = onInsertBefore ? (
    <button type="button" className={styles.insertButton} onClick={onInsertBefore} aria-label={`${previousName ?? '앞 일정'}·${name} 사이에 넣기`}>
      <Plus size={14} strokeWidth={2.2} aria-hidden="true" />
      넣기
    </button>
  ) : null;

  const onHandleKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowUp' && canUp) {
      event.preventDefault();
      actions.moveItem(item.id, 'up');
    } else if (event.key === 'ArrowDown' && canDown) {
      event.preventDefault();
      actions.moveItem(item.id, 'down');
    }
  };

  return (
    <li
      ref={presence.ref}
      id={`item-${item.id}`}
      data-item-id={item.id}
      className={cx(styles.row, item.fixed && styles.rowFixed, selected && styles.rowSelected, dragging && styles.rowDragging, dropMark === 'before' && styles.dropBefore, dropMark === 'after' && styles.dropAfter, presence.className)}
      style={dragging || presence.style ? { ...presence.style, ...(dragging ? { transform: `translateY(${dragOffset}px)` } : null) } : undefined}
      {...presence.props}
    >
      {presence.overlay}
      {presence.description}
      {/* 폰 요약 한 줄: 시간 · 이름만. 누르면 팝업. 데스크톱에서는 숨겨요(CSS). "넣기"는 장소 사진 시간표(plan.rowPhotos)를 꺼도 보여요. */}
      {(photos && travelMinutes !== null) || insert ? (
        <div className={cx(styles.rowSummaryTravel, insert && styles.rowSummaryTravelInsert)}>
          {photos && travelMinutes !== null ? <span>이동 {travelMinutes}분{travel?.source === 'user' ? ' · 직접 입력' : ` · ${modeText}추정`}</span> : null}
          {insert}
        </div>
      ) : null}
      <button type="button" className={cx(styles.rowSummary, photos && styles.rowSummaryRich)} onClick={() => onOpen(item.id)} aria-haspopup="dialog">
        <span className="sr-only">{openLabel}</span>
        <span className={styles.rowSummaryTime} aria-hidden="true">
          {photos ? item.start : `${item.start}–${item.end}`}
        </span>
        {thumb}
        {photos ? (
          <span className={styles.rowSummaryText} aria-hidden="true">
            <span className={styles.rowSummaryName}>{name}</span>
            <span className={styles.rowSummarySub}>
              {place?.category ?? '장소 확인 필요'} · {formatDuration(duration)}
            </span>
          </span>
        ) : (
          <span className={styles.rowSummaryName} aria-hidden="true">{name}</span>
        )}
        {item.fixed ? <Icon icon={Pin} size={13} className={styles.rowSummaryPin} /> : null}
        <Icon icon={ChevronRight} size={16} className={styles.rowSummaryChevron} />
      </button>
      <div className={styles.rowFull}>
        {/* 추정할 수 없는 이동(좌표 없음·너무 멂)은 시간을 지어내지 않고 줄도 비워 둬요(PRD AC-ID3-1). 직접 넣으려면 팝업에서 입력해요. */}
        {travelMinutes !== null || insert ? (
          <div className={styles.travel}>
            <span className={styles.travelLine} aria-hidden="true" />
            {travelMinutes !== null ? (
              <>
                <span>이동 {travelMinutes}분</span>
                {travel?.source === 'user' ? (
                  <Chip variant="light" title="직접 입력한 이동 시간이에요.">직접 입력</Chip>
                ) : (
                  <>
                    <Chip variant="dashed" title="두 장소의 직선거리로 어림한 시간이에요. 실제 길찾기·교통 결과가 아니에요.">추정</Chip>
                    <span className={styles.fineNote}>{modeText}직선거리 기준</span>
                  </>
                )}
              </>
            ) : null}
            {insert}
          </div>
        ) : null}
        <div className={styles.rowMain}>
          {item.fixed ? (
            <span className={styles.handleLocked} title="고정한 일정은 옮기지 않아요">
              <Icon icon={Lock} size={15} />
              <span className="sr-only">고정한 일정</span>
            </span>
          ) : (
            <button type="button" className={styles.handle} aria-label={`${name} 순서 바꾸기. 위아래 화살표 키로 옮겨요`} onPointerDown={(event) => onHandlePointerDown(event, item.id)} onKeyDown={onHandleKey}>
              <Icon icon={GripVertical} size={16} />
            </button>
          )}
          {/* 줄 전체(손잡이 밖)가 팝업 여는 버튼이에요 */}
          <button type="button" className={cx(styles.rowOpen, photos && styles.rowOpenPhoto)} onClick={() => onOpen(item.id)} aria-haspopup="dialog">
            <span className="sr-only">{openLabel}</span>
            <span className={styles.rowTime} aria-hidden="true">
              <span className={styles.rowStart}>{item.start}</span>
              <span className={styles.rowEnd}>~ {item.end}</span>
            </span>
            {thumb}
            <span className={styles.rowText} aria-hidden="true">
              <span className={styles.rowName}>{name}</span>
              <span className={styles.rowChips}>
                <span className={styles.rowMeta}>
                  {place?.category ?? '장소 확인 필요'} · {formatDuration(duration)}
                </span>
                {item.fixed ? <Chip variant="pink" icon={Pin}>고정</Chip> : <Chip variant="lime">계획</Chip>}
                {reserved ? <Chip variant="pink">예약 시각</Chip> : null}
                {!item.fixed && item.timeSource === 'user' ? <Chip>직접 정한 시각</Chip> : null}
                {place?.source === 'sample' ? <Chip variant="warn">샘플 정보</Chip> : null}
              </span>
            </span>
            <Icon icon={ChevronRight} size={18} className={styles.rowOpenChevron} />
          </button>
        </div>
      </div>
    </li>
  );
}
