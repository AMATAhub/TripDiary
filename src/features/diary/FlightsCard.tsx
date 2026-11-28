import { useState } from 'react';
import { Pencil, PlaneLanding, PlaneTakeoff, Plus } from 'lucide-react';
import { formatMonthDay, weekdayKo } from '@/domain/date';
import { flightInputOf, flightLegs } from '@/domain/dayPlan';
import type { Place, Trip } from '@/domain/types';
import { RoundTripDialog } from '@/features/plan/RoundTripDialog';
import { usePlanActions } from '@/features/plan/usePlanActions';
import { Button, Card, CardHead, cx, EmptyState } from '@/ui';
import styles from './diary.module.css';

/**
 * 떠나기 전 다이어리의 항공편 카드: 가는 편·오는 편을 탑승권처럼 보여 줘요.
 * 버튼은 하나("왕복 항공편 설정")이고, 대화상자에서 가는 편 → 오는 편을 차례로 넣어요.
 * 넣은 항공편은 일정 계획에 고정 일정으로 들어가고, 빈 시간 추천은 도착 뒤·출발 전까지만 나와요.
 */
export function FlightsCard({ trip }: { trip: Trip }) {
  const actions = usePlanActions(trip.id);
  const [open, setOpen] = useState(false);
  const { out, back, others } = flightLegs(trip.places, trip);
  const tickets: { kind: string; place: Place }[] = [...(out ? [{ kind: '가는 편', place: out }] : []), ...others.map((place) => ({ kind: '항공편', place })), ...(back ? [{ kind: '오는 편', place: back }] : [])];
  const openButton = (variant: 'primary' | 'ghost', size: 'md' | 'sm') => (
    <Button variant={variant} size={size} icon={tickets.length ? Pencil : Plus} onClick={() => setOpen(true)}>
      {tickets.length ? '왕복 항공편 고치기' : '왕복 항공편 설정'}
    </Button>
  );

  return (
    <Card variant="strong" className={styles.flights} labelledBy="diary-flights">
      <CardHead id="diary-flights" icon={PlaneTakeoff} title="비행기 예약 일정" level={2} right={tickets.length ? openButton('ghost', 'sm') : undefined} />
      {tickets.length === 0 ? (
        <EmptyState icon={PlaneTakeoff} title="항공편을 넣어 두세요" body="가는 편·오는 편의 편명과 출발·도착 시각을 넣으면 일정에 고정되고, 첫날은 도착 뒤부터·마지막 날은 출발 전까지만 할 일을 추천해요." actions={openButton('primary', 'md')} />
      ) : (
        <ul className={styles.ticketList}>
          {tickets.map(({ kind, place }) => {
            const input = flightInputOf(place);
            return (
              <li key={place.id} className={cx(styles.ticket, kind === '오는 편' && styles.ticketBack)}>
                <span className={styles.ticketKind}>{kind}</span>
                <div className={styles.ticketRoute}>
                  <span className={styles.ticketEnd}>
                    <PlaneTakeoff size={15} strokeWidth={1.8} aria-hidden="true" />
                    <strong>{input?.depTime || '--:--'}</strong>
                    <span>{input?.from || '출발'}</span>
                  </span>
                  <span className={styles.ticketLine} aria-hidden="true" />
                  <span className={styles.ticketEnd}>
                    <PlaneLanding size={15} strokeWidth={1.8} aria-hidden="true" />
                    <strong>{input?.arrTime || '--:--'}</strong>
                    <span>{input?.to || '도착'}</span>
                  </span>
                </div>
                <span className={styles.ticketMeta}>
                  {input ? input.number || '편명 미정' : place.name.replace(/^✈\s*/, '')}
                  {input ? ` · ${formatMonthDay(input.depDate)} (${weekdayKo(input.depDate)})` : ''}
                  {input && input.arrDate !== input.depDate ? ` → ${formatMonthDay(input.arrDate)} 도착` : ''}
                </span>
              </li>
            );
          })}
          {!back ? <li className={styles.ticketMissing}>오는 편은 아직 없어요. 정해지면 위의 “왕복 항공편 고치기”에서 넣어 주세요.</li> : null}
        </ul>
      )}
      {open ? <RoundTripDialog trip={trip} onClose={() => setOpen(false)} onSave={(legs) => actions.saveFlights(legs)} /> : null}
    </Card>
  );
}
