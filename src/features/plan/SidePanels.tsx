import { isFramePlace } from '@/domain/dayPlan';
import { CalendarPlus, CircleAlert, CircleCheck, MapPinOff, TriangleAlert } from 'lucide-react';
import { type LocalDate, formatMonthDay } from '@/domain/date';
import { type FarPlace, farPlacesMessage } from '@/domain/destinationFit';
import { type Conflict, type UnplacedPlace, hoursUnconfirmed } from '@/domain/schedule';
import type { Trip } from '@/domain/types';
import { Card, CardHead, Chip, Icon, IconButton } from '@/ui';
import type { PlanActions } from './usePlanActions';
import styles from './plan.module.css';

/** 확인이 필요한 점 목록. 누르면 그 일정으로 가요. */
export function ConflictPanel({ conflicts, onOpen, far = [], destinationNames = '', trip }: { conflicts: readonly Conflict[]; onOpen: (conflict: Conflict) => void; far?: readonly FarPlace[]; destinationNames?: string; trip?: Trip }) {
  const errors = conflicts.filter((conflict) => conflict.severity === 'error').length;
  const warns = conflicts.length - errors;
  // 목적지에서 먼 장소 안내(P17)도 확인할 점이에요: 머리 칩이 "없음"이라고 하지 않게 "알림 n"으로 세요
  const notices = far.length > 0 ? 1 : 0;
  // 일정에 들어간 장소 중 영업시간을 모르는 곳(장소 수). 충돌·확인 필요와 따로 세요.
  const unconfirmed = trip ? new Set(trip.schedule.filter((item) => hoursUnconfirmed(trip.places.find((place) => place.id === item.placeId))).map((item) => item.placeId)).size : 0;
  const summary = [errors > 0 ? `충돌 ${errors}` : '', warns > 0 ? `확인 필요 ${warns}` : '', unconfirmed > 0 ? `영업시간 확인 ${unconfirmed}` : '', notices > 0 ? `알림 ${notices}` : ''].filter(Boolean).join(' · ');
  return (
    <Card labelledBy="plan-conflicts">
      <CardHead
        id="plan-conflicts"
        icon={summary ? TriangleAlert : CircleCheck}
        title="확인할 점"
        right={summary ? <Chip variant="warn">{summary}</Chip> : <Chip variant="lime">없음</Chip>}
      />
      {conflicts.length === 0 ? (
        <p className={styles.fineNote}>
          {unconfirmed > 0 ? `겹치는 일정·모자란 이동 시간은 없어요. 영업시간을 모르는 곳이 ${unconfirmed}곳 있어요.` : '겹치는 일정, 모자란 이동 시간, 영업시간 밖 일정이 없어요.'}
        </p>
      ) : (
        <ul className={styles.conflictList}>
          {conflicts.map((conflict) => (
            <li key={conflict.key}>
              <button type="button" className={styles.conflictButton} onClick={() => onOpen(conflict)}>
                <span className={conflict.severity === 'error' ? styles.conflictError : styles.conflictWarn}>
                  <Icon icon={conflict.severity === 'error' ? CircleAlert : TriangleAlert} size={14} />
                  <span className="sr-only">{conflict.severity === 'error' ? '충돌' : '확인 필요'}</span>
                </span>
                <span className={styles.conflictText}>
                  {conflict.date ? <span className={styles.conflictDate}>{formatMonthDay(conflict.date)}</span> : null}
                  {conflict.message}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {conflicts.length > 0 && unconfirmed > 0 ? <p className={styles.fineNote}>영업시간을 모르는 곳이 {unconfirmed}곳 있어요.</p> : null}
      {far.length > 0 ? <p className={styles.fineNote}>{farPlacesMessage(far, destinationNames)}</p> : null}
    </Card>
  );
}

/** 일정에 아직 없는 장소와 그 이유 */
export function UnplacedPanel({ trip, unplaced, actions, defaultDate, onSelect }: { trip: Trip; unplaced: readonly UnplacedPlace[]; actions: PlanActions; defaultDate: LocalDate; onSelect: (placeId: string) => void }) {
  const scheduled = new Set(trip.schedule.map((item) => item.placeId));
  const waiting = trip.places.filter((place) => !scheduled.has(place.id) && !isFramePlace(place));
  if (waiting.length === 0) return null;
  return (
    <Card labelledBy="plan-unplaced">
      <CardHead id="plan-unplaced" icon={MapPinOff} title="아직 일정에 없는 곳" right={<Chip variant="dashed">{waiting.length}곳</Chip>} />
      <ul className={styles.unplacedList}>
        {waiting.map((place) => {
          const reason = unplaced.find((entry) => entry.placeId === place.id);
          return (
            <li key={place.id} className={styles.unplacedRow}>
              <button type="button" className={styles.unplacedName} onClick={() => onSelect(place.id)}>
                {place.name}
                <span className={styles.unplacedReason}>{reason ? reason.message : '추천 일정을 적용하면 들어갈 수 있어요.'}</span>
              </button>
              <IconButton icon={CalendarPlus} size="sm" label={`${place.name} ${formatMonthDay(defaultDate)} 일정에 넣기`} onClick={() => actions.addToSchedule(place.id, defaultDate)} />
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
